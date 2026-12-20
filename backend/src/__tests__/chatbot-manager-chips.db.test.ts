import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Manager Orla chips (owner decision D15, 2026-12-20; MA-23 / RM-A11 in the
 * full-traversal audit): a manager and an RM opening Orla were offered My
 * payslips, My contract, My documents, My hours and My messages, and nothing
 * for running a shift. Their chips are now "Who is working today?", "Rooms
 * waiting for inspection", "Open requests" and "Today's board", in their own
 * language.
 *
 * Tapped through the real orchestrator (exchangeMessage with command_id, the
 * exact request the apps send), on the L0 path, so no model is called; the
 * chip manifest through the real controller. Real Postgres, tagged fictional
 * data, deleted afterwards. The room states are fixture setup -- the path
 * under test is the chip and the tool, which only read them.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import type { Request, Response } from 'express';
import { loadEnv } from '../config/env.js';
import { getPrisma } from '../lib/db.js';
import { todayInCalendarTimezone } from '../lib/utils.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { actorFromRequest, type ActorContext } from '../modules/chatbot/tools/actor.js';
import { chatbotService } from '../modules/chatbot/service.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { listCommands } from '../modules/chatbot/controller.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `cmc${Date.now()}`;
const TODAY = todayInCalendarTimezone();
const ids = { hotel: '', mgr: '', worker: '' };
let mgr: ActorContext;
let worker: ActorContext;

const auth = (userId: string, role: string, scope: unknown) => ({
  userId,
  role,
  permissions: ROLE_PERMISSIONS[role.toUpperCase()] ?? [],
  scope,
});
const actor = (userId: string, role: string, scope: unknown) =>
  actorFromRequest({ auth: auth(userId, role, scope) } as unknown as Request);

async function tap(who: ActorContext, commandId: string) {
  const conversation = await chatbotService.startConversation(who);
  return chatbotService.exchangeMessage(conversation.id, who, { commandId });
}

async function chips(userId: string, role: string, scope: unknown): Promise<Array<{ id: string; label: string }>> {
  let body: { data: Array<{ id: string; label: string }> } | undefined;
  const res = { status: () => res, json: (b: typeof body) => { body = b; return res; } } as unknown as Response;
  const req = { auth: auth(userId, role, scope), requestId: 'test' } as unknown as Request;
  let failure: unknown;
  await listCommands(req, res, (e?: unknown) => { failure = e; });
  if (failure) throw failure;
  return body!.data;
}

beforeAll(async () => {
  loadEnv();
  const user = async (first: string, role: 'MANAGER' | 'WORKER') =>
    (await p.user.create({ data: { email: `${tag}-${first.toLowerCase()}@example.invalid`, password_hash: 'x', first_name: first, last_name: tag, role } })).id;
  ids.mgr = await user('Mia', 'MANAGER');
  ids.worker = await user('Wim', 'WORKER');
  ids.hotel = (await p.hotel.create({ data: { name: `${tag} Lindenhof`, city: 'Berlin', address: 'Teststr. 1', manager_user_id: ids.mgr } })).id;
  mgr = actor(ids.mgr, 'manager', { type: 'hotel', hotel_id: ids.hotel });
  worker = actor(ids.worker, 'worker', null);

  await new HousekeepingService().importRooms(
    { userId: ids.mgr, role: 'manager', scope: { type: 'hotel', hotel_id: ids.hotel } } as never,
    ids.hotel,
    ['101', '102', '103', '104'].map((n) => ({ floor: '1. OG', number: n }))
  );
  const rooms = await p.hotelRoom.findMany({ where: { hotel_id: ids.hotel } });
  const state = { '101': 'INSPECTION', '102': 'INSPECTION', '103': 'UNCLEAN', '104': 'CLEAN' } as const;
  for (const room of rooms) {
    await p.roomDay.create({
      data: {
        room_id: room.id,
        hotel_id: ids.hotel,
        day: new Date(`${TODAY}T00:00:00.000Z`),
        occupancy: 'DEPARTURE',
        cleaning_status: state[room.number as keyof typeof state],
      },
    });
  }
});

afterAll(async () => {
  const users = [ids.mgr, ids.worker].filter(Boolean);
  await p.auditLog.deleteMany({ where: { actor_id: { in: users } } });
  await p.chatbotConversation.deleteMany({ where: { worker_id: { in: users } } });
  await p.hotel.deleteMany({ where: { id: ids.hotel } });
  await p.user.deleteMany({ where: { id: { in: users } } });
});

describe('the chips a manager is shown (D15)', () => {
  it('a manager gets the four management chips, and no worker chips', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: null } });
    const list = await chips(ids.mgr, 'manager', { type: 'hotel', hotel_id: ids.hotel });
    expect(list.map((c) => c.id)).toEqual(['team_today', 'rooms_to_inspect', 'open_requests', 'today_board']);
    expect(list[0]!.label).toBe('Who is working today?');
  });

  it('labels them in the language the manager chose in the app', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: 'de' } });
    const list = await chips(ids.mgr, 'manager', { type: 'hotel', hotel_id: ids.hotel });
    expect(list.map((c) => c.label)).toEqual(['Wer arbeitet heute?', 'Zimmer zur Kontrolle', 'Offene Anfragen', 'Zimmerübersicht heute']);
  });

  it('a worker still gets their own chips and none of the management ones', async () => {
    const list = (await chips(ids.worker, 'worker', null)).map((c) => c.id);
    expect(list).toEqual(expect.arrayContaining(['my_shifts', 'my_payslips']));
    for (const id of ['team_today', 'rooms_to_inspect', 'open_requests', 'today_board']) expect(list).not.toContain(id);
  });
});

describe('tapping a chip answers it (D15)', () => {
  it('"Rooms waiting for inspection" lists exactly the rooms waiting for a check', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: null } });
    const result = await tap(mgr, 'rooms_to_inspect');
    expect(result.route).toBe('L0');
    expect(result.reply).toMatch(/2 rooms waiting for inspection/);
    expect(result.reply).toContain('101, 102');
    expect(result.reply).not.toContain('103');
    expect(result.reply).not.toContain('104');
  });

  it('answers it in German for a German-speaking manager', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: 'de' } });
    const result = await tap(mgr, 'rooms_to_inspect');
    expect(result.reply).toMatch(/2 Zimmer warten .* auf die Kontrolle: 101, 102/);
  });

  it('"Today\'s board" gives the whole board', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: null } });
    const result = await tap(mgr, 'today_board');
    expect(result.route).toBe('L0');
    expect(result.reply).toContain('Room board');
    expect(result.reply).toMatch(/To clean: 1 \(103\)/);
  });

  it('a worker tapping a management chip is refused, not answered', async () => {
    const result = await tap(worker, 'rooms_to_inspect');
    expect(result.reply).not.toContain('101');
  });
});

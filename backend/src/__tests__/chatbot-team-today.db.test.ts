import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * WM-1 and MA-ORLA-1, 2026-12-20 full-traversal audit, seen live on production:
 *
 *  - "who is working today?" answered with 20-29 Dec, newest BOOKED first,
 *    cancelled shifts included -- the L0 command sent no day at all;
 *  - asked in German ("wer arbeitet heute"), Orla answered in English: the
 *    tool's sentences were English literals and language never reached them.
 *
 * Driven through the real orchestrator (chatbotService.exchangeMessage) on the
 * L0 path, which spends nothing with the model provider, against real
 * Postgres. Fictional tagged data, deleted afterwards.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import type { Request } from 'express';
import { loadEnv } from '../config/env.js';
import { getPrisma } from '../lib/db.js';
import { todayInCalendarTimezone } from '../lib/utils.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { actorFromRequest, type ActorContext } from '../modules/chatbot/tools/actor.js';
import { chatbotService } from '../modules/chatbot/service.js';
import { executeTool } from '../modules/chatbot/tools/executor.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `ctt${Date.now()}`;
const ids = { group: '', hotel: '', mgr: '', anna: '', bert: '', cora: '' };
let mgr: ActorContext;

const actor = (userId: string, role: string, scope: unknown) =>
  actorFromRequest({
    auth: { userId, role, permissions: ROLE_PERMISSIONS[role.toUpperCase()] ?? [], scope },
  } as unknown as Request);

const day = (offset: number) => {
  const d = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};

async function ask(text: string): Promise<string> {
  const conversation = await chatbotService.startConversation(mgr);
  const result = await chatbotService.exchangeMessage(conversation.id, mgr, { text });
  expect(result.route).toBe('L0'); // no model call: the answer is the tool's own
  return result.reply;
}

beforeAll(async () => {
  loadEnv();
  ids.group = (await p.hotelGroup.create({ data: { name: `${tag} Group` } })).id;
  const user = async (first: string, role: 'MANAGER' | 'WORKER') =>
    (await p.user.create({ data: { email: `${tag}-${first.toLowerCase()}@example.invalid`, password_hash: 'x', first_name: first, last_name: tag, role } })).id;
  ids.mgr = await user('Mia', 'MANAGER');
  ids.hotel = (await p.hotel.create({ data: { name: `${tag} Hotel`, city: 'Berlin', address: 'Teststr. 1', hotel_group_id: ids.group, manager_user_id: ids.mgr } })).id;
  ids.anna = await user('Anna', 'WORKER');
  ids.bert = await user('Bert', 'WORKER');
  ids.cora = await user('Cora', 'WORKER');
  mgr = actor(ids.mgr, 'manager', { type: 'hotel', hotel_id: ids.hotel });

  const shift = (worker: string, offset: number, status: 'CONFIRMED' | 'CANCELLED', bookedAgoMs: number) =>
    p.workerAssignment.create({
      data: { worker_id: worker, hotel_id: ids.hotel, assigned_by_id: ids.mgr, day: day(offset), status, confirmed_at: new Date(Date.now() - bookedAgoMs) },
    });
  await shift(ids.anna, 0, 'CONFIRMED', 20 * 86_400_000); // today, booked long ago
  await shift(ids.bert, 0, 'CANCELLED', 10 * 86_400_000); // today, but cancelled
  await shift(ids.cora, 7, 'CONFIRMED', 60_000); // next week, booked a minute ago
});

afterAll(async () => {
  const users = [ids.mgr, ids.anna, ids.bert, ids.cora].filter(Boolean);
  await p.auditLog.deleteMany({ where: { actor_id: { in: users } } });
  await p.workerAssignment.deleteMany({ where: { hotel_id: ids.hotel } });
  await p.chatbotConversation.deleteMany({ where: { worker_id: { in: users } } });
  await p.hotel.deleteMany({ where: { id: ids.hotel } });
  await p.hotelGroup.deleteMany({ where: { id: ids.group } });
  await p.user.deleteMany({ where: { id: { in: users } } });
});

describe('"who is working today?" (WM-1)', () => {
  it('names only today\'s active shift: no cancelled one, no later day', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: null } });
    const text = await ask('who is working today');
    expect(text).toContain('Anna');
    expect(text).not.toContain('Bert');
    expect(text).not.toContain('Cora');
  });
});

describe('Orla answers in the person\'s language (MA-ORLA-1, D24)', () => {
  it('answers a German question in German', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: null } });
    const text = await ask('wer arbeitet heute');
    expect(text).toContain('Anna');
    expect(text).toMatch(/\bam\b/);
    expect(text).not.toMatch(/\bon\b/);
  });

  it('a language chosen in the app wins over the language typed', async () => {
    await p.user.update({ where: { id: ids.mgr }, data: { preferred_language: 'fr' } });
    const text = await ask('who is working today');
    expect(text).toMatch(/Anna \S+ le /); // full name, then the French connector
  });
});

describe('refusal', () => {
  it('a worker cannot run the team tool', async () => {
    const worker = actor(ids.anna, 'worker', null);
    const outcome = await executeTool({ toolName: 'assignments.list_for_my_team', rawArgs: {}, actor: worker });
    expect(outcome.status).toBe('DENIED');
  });
});

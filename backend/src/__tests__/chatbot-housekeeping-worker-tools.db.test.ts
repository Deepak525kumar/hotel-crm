import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Orla's room-board CLEANER tools against a REAL Postgres (step 4,
 * ROOM_BOARD_PLAN; owner approval 2026-12-13). Called the way the
 * orchestrator calls them, with the worker's real ROLE_PERMISSIONS, and every
 * write read back from the rows -- including the ORLA source on the audit
 * event and the RoomLog that Finish must write exactly once.
 * Fictional data only, tagged and deleted afterwards.
 */

jest.mock('../lib/logger.js', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import type { Request } from 'express';
import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { todayInCalendarTimezone } from '../lib/utils.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { actorFromRequest, type ActorContext } from '../modules/chatbot/tools/actor.js';
import {
  finishRoomTool,
  myRoomsTodayTool,
  roomsToCheckTool,
  startRoomTool,
} from '../modules/chatbot/tools/definitions/housekeeping-worker.tools.js';
import { logRoomCleaned } from '../modules/chatbot/tools/definitions/daily-operations.tools.js';
import { withReplyLanguage } from '../modules/chatbot/i18n/replies.js';

jest.setTimeout(60_000);

const p = getPrisma();
const hk = new HousekeepingService();
const tag = `hkwrk${Date.now()}`;
const TODAY = todayInCalendarTimezone();
const day = new Date(`${TODAY}T00:00:00.000Z`);

let hotelId = '';
let ada: ActorContext;
let ben: ActorContext;
let off: ActorContext; // a worker with no checked-in shift

const actor = (userId: string) =>
  actorFromRequest({
    auth: { userId, role: 'worker', permissions: ROLE_PERMISSIONS.WORKER ?? [], scope: { type: 'self' } },
  } as unknown as Request);

type Args = Parameters<typeof startRoomTool.invoke>[0];
const run = async (tool: { invoke: (a: never, x: ActorContext) => unknown; compress: (r: unknown) => { summary: string } }, args: object, who: ActorContext) =>
  tool.compress(await tool.invoke(args as never, who)).summary;

beforeAll(async () => {
  hotelId = (await p.hotel.create({ data: { name: `${tag} Lindenhof`, city: 'Berlin', address: 'Teststr. 1' } })).id;
  const mk = (n: string, role: string) =>
    p.user.create({ data: { email: `${tag}-${n}@example.invalid`, password_hash: 'x', first_name: n, last_name: 'Beispiel', role: role as never } });
  const m = await mk('Mona', 'MANAGER');
  const [a, b, o] = await Promise.all([mk('Ada', 'WORKER'), mk('Ben', 'WORKER'), mk('Olli', 'WORKER')]);
  for (const w of [a!, b!]) {
    await p.workerAssignment.create({
      data: { worker_id: w.id, hotel_id: hotelId, assigned_by_id: m.id, day, status: 'IN_PROGRESS', started_at: new Date() },
    });
  }
  ada = actor(a!.id);
  ben = actor(b!.id);
  off = actor(o!.id);
  const mgr = { userId: m.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotelId } } as never;
  await hk.importRooms(mgr, hotelId, ['101', '102', '103', '104'].map((n) => ({ floor: '1. OG', number: n })));
  await hk.setOccupancy(mgr, { hotel_id: hotelId, day: TODAY, rooms: [
    { room: '101', occupancy: 'STAYOVER' }, { room: '102', occupancy: 'DEPARTURE' },
    { room: '103', occupancy: 'DEPARTURE' }, { room: '104', occupancy: 'VACANT' },
  ] });
});

afterAll(async () => {
  await p.roomLog.deleteMany({ where: { hotel_id: hotelId } });
  await p.workerAssignment.deleteMany({ where: { hotel_id: hotelId } });
  await p.hotel.deleteMany({ where: { name: { startsWith: tag } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('housekeeping cleaner tools (real database)', () => {
  it('are offered to workers only, with permissions the worker really holds', () => {
    for (const t of [myRoomsTodayTool, startRoomTool, finishRoomTool]) {
      expect(t.audience).toEqual(['worker']);
      for (const perm of [t.permission].flat()) expect(ROLE_PERMISSIONS.WORKER).toContain(perm);
    }
    expect(finishRoomTool.confirm).toBe(true);
  });

  it('lists rooms to clean, departures before stayovers, vacant rooms left out', async () => {
    const s = await run(myRoomsTodayTool, {}, ada);
    expect(s).toContain('Still to clean');
    expect(s.indexOf('102')).toBeLessThan(s.indexOf('101 (stayover)'));
    expect(s).not.toContain('104');
  });

  it('start claims the room, recorded as ORLA; a colleague is refused by name', async () => {
    expect(await run(startRoomTool, { room_number: '102' } satisfies Args, ada)).toContain('102 is yours');
    const row = await p.roomDay.findFirstOrThrow({ where: { hotel_id: hotelId, day, room: { number: '102' } }, include: { events: true } });
    expect(row.cleaning_status).toBe('IN_PROGRESS');
    expect(row.events.find((e) => e.to_status === 'IN_PROGRESS')).toMatchObject({ source: 'ORLA' });
    expect(await run(startRoomTool, { room_number: '102' }, ben)).toContain('Ada Beispiel');
  });

  // 2026-12-14: "I started 101 by mistake" -- stop releases only the
  // cleaner's own claim, recorded as ORLA, and refuses anyone else's.
  it('stop releases a room the cleaner started by mistake, and only their own', async () => {
    expect(await run(startRoomTool, { room_number: '101' }, ada)).toContain('101 is yours');
    expect(await run(startRoomTool, { room_number: '101', stop: true }, ben)).not.toContain('free again');
    expect(await run(startRoomTool, { room_number: '101', stop: true } satisfies Args, ada)).toContain('101 is free again');
    const row = await p.roomDay.findFirstOrThrow({ where: { hotel_id: hotelId, day, room: { number: '101' } }, include: { events: true } });
    expect(row.cleaning_status).toBe('UNCLEAN');
    expect(row.cleaned_by_id).toBeNull();
    expect(row.events.find((e) => e.from_status === 'IN_PROGRESS' && e.to_status === 'UNCLEAN')).toMatchObject({ source: 'ORLA' });
  });

  it('refuses a room that is not on the list, and a worker not on shift', async () => {
    expect(await run(startRoomTool, { room_number: '999' }, ada)).toContain('no room 999');
    expect(await run(startRoomTool, { room_number: '103' }, off)).not.toContain('is yours');
    expect((await p.roomDay.findFirstOrThrow({ where: { hotel_id: hotelId, day, room: { number: '103' } } })).cleaning_status).toBe('UNCLEAN');
  });

  it('finish writes exactly one room log and moves the room to inspection', async () => {
    // Ben never started 102: finish falls back to the typed log, which refuses
    // a room already being cleaned by someone else -- nothing is written.
    expect(await run(finishRoomTool, { room_number: '102' }, ben)).not.toContain('waits for a check');
    expect(await p.roomLog.count({ where: { hotel_id: hotelId, room_number: '102' } })).toBe(0);
    expect(await run(finishRoomTool, { room_number: '102' }, ada)).toContain('waits for a check');
    const row = await p.roomDay.findFirstOrThrow({ where: { hotel_id: hotelId, day, room: { number: '102' } }, include: { events: true } });
    expect(row.cleaning_status).toBe('INSPECTION');
    expect(row.events.find((e) => e.to_status === 'INSPECTION')).toMatchObject({ source: 'ORLA' });
    expect(await p.roomLog.count({ where: { hotel_id: hotelId, room_number: '102' } })).toBe(1);
    expect(await run(myRoomsTodayTool, {}, ada)).toContain('Finished today: 102');
  });

  it('"done with 103" through the unconfirmed rooms.log_cleaned points to the confirmed finish and writes nothing (SEC-RB4-01/M3)', async () => {
    await run(startRoomTool, { room_number: '103' }, ada);
    expect(await run(logRoomCleaned, { room_number: '103' }, ada)).toContain('finish room 103');
    const row = await p.roomDay.findFirstOrThrow({ where: { hotel_id: hotelId, day, room: { number: '103' } } });
    expect(row.cleaning_status).toBe('IN_PROGRESS');
    expect(await p.roomLog.count({ where: { hotel_id: hotelId, room_number: '103' } })).toBe(0);
    expect(await run(finishRoomTool, { room_number: '103' }, ada)).toContain('waits for a check');
  });

  it('finish never turns an unknown room or a range into a typed log on a board hotel (M1)', async () => {
    for (const said of ['999', '101-103']) {
      expect(await run(finishRoomTool, { room_number: said }, ada)).not.toMatch(/logged|finished/);
    }
    expect(await run(finishRoomTool, { room_number: '101' }, ada)).toContain('Start room 101');
    expect(await p.roomLog.count({ where: { hotel_id: hotelId, room_number: { in: ['999', '101-103', '101'] } } })).toBe(0);
  });

  it('rooms_to_check: a checker on shift sees the rooms waiting, with who cleaned them; checker only', async () => {
    expect(roomsToCheckTool.audience).toEqual(['checker']);
    for (const perm of [roomsToCheckTool.permission].flat()) {
      expect(ROLE_PERMISSIONS.CHECKER).toContain(perm);
      // quality:write keeps it checker-only even without `audience`.
    }
    expect(ROLE_PERMISSIONS.WORKER).not.toContain('quality:write');
    const c = await p.user.create({ data: { email: `${tag}-Cleo@example.invalid`, password_hash: 'x', first_name: 'Cleo', last_name: 'Beispiel', role: 'CHECKER' } });
    const mgr = await p.user.findFirstOrThrow({ where: { email: `${tag}-Mona@example.invalid` } });
    await p.workerAssignment.create({ data: { worker_id: c.id, hotel_id: hotelId, assigned_by_id: mgr.id, day, status: 'IN_PROGRESS', started_at: new Date() } });
    const checker = actorFromRequest({
      auth: { userId: c.id, role: 'checker', permissions: ROLE_PERMISSIONS.CHECKER ?? [], scope: { type: 'self' } },
    } as unknown as Request);
    const s = await run(roomsToCheckTool, {}, checker);
    // 102 and 103 were finished by Ada earlier in this file; 101 never was.
    expect(s).toContain('102 by Ada Beispiel');
    expect(s).toContain('103 by Ada Beispiel');
    expect(s).not.toMatch(/\b101\b/);
  });
});

/** D24 (2026-12-23): a German turn gets German; outside a turn, English. */
describe('cleaner tool replies in the turn language', () => {
  it('start reads German', () => {
    expect(withReplyLanguage('de', () => startRoomTool.compress({ started: '214' }).summary)).toBe('Zimmer 214 gehört dir – begonnen.');
  });

  it('a German refusal: a room that is not on the list, and nothing is written', async () => {
    const said = await withReplyLanguage('de', () => run(startRoomTool, { room_number: '999' }, ada));
    expect(said).toBe(`Im ${tag} Lindenhof gibt es kein Zimmer 999.`);
  });
});

import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Orla's room-board manager tools against a REAL Postgres (step 3,
 * ROOM_BOARD_PLAN). The tools are called the way the orchestrator calls
 * them -- prepare, then invoke with the prepared arguments -- and every write
 * is read back from the rows. Mocked tool tests here have previously passed
 * against invented service shapes (CHATBOT_HANDOFF §6b); this one cannot.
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
import { isRetired } from '../modules/chatbot/tools/registry.js';
import { withReplyLanguage } from '../modules/chatbot/i18n/replies.js';
import {
  boardSummaryTool,
  copyOccupancyTool,
  setOccupancyTool,
  setRoomStatusTool,
} from '../modules/chatbot/tools/definitions/housekeeping.tools.js';

jest.setTimeout(60_000);

const p = getPrisma();
const hk = new HousekeepingService();
const tag = `hkorla${Date.now()}`;
const TODAY = todayInCalendarTimezone();
const d = new Date(`${TODAY}T12:00:00Z`);
d.setUTCDate(d.getUTCDate() - 1);
const YESTERDAY = d.toISOString().slice(0, 10);

let hotelId = '';
let hotelName = '';
let otherName = '';
let mgr: ActorContext;
let otherMgr: ActorContext;

const actor = (userId: string, role: string, hotel: string) =>
  actorFromRequest({
    auth: { userId, role, permissions: ROLE_PERMISSIONS[role.toUpperCase()] ?? [], scope: { type: 'hotel', hotel_id: hotel } },
  } as unknown as Request);

async function prepared<A>(tool: { prepare?: (a: A, x: ActorContext) => Promise<unknown> }, args: A, who = mgr) {
  return (await tool.prepare!(args, who)) as { args?: A; refused?: { code: string; message: string } };
}

async function occ(day: string) {
  const rows = await p.roomDay.findMany({ where: { hotel_id: hotelId, day: new Date(`${day}T00:00:00.000Z`) }, include: { room: true } });
  return Object.fromEntries(rows.map((r) => [r.room.number, `${r.occupancy ?? '-'}/${r.cleaning_status ?? '-'}`]));
}

beforeAll(async () => {
  const h = await p.hotel.create({ data: { name: `${tag} Lindenhof`, city: 'Berlin', address: 'Teststr. 1' } });
  const h2 = await p.hotel.create({ data: { name: `${tag} Ahornhaus`, city: 'Berlin', address: 'Teststr. 2' } });
  hotelId = h.id;
  hotelName = h.name;
  otherName = h2.name;
  const u = await p.user.create({ data: { email: `${tag}-m@example.invalid`, password_hash: 'x', first_name: 'Mona', last_name: 'Testperson', role: 'MANAGER' } });
  mgr = actor(u.id, 'manager', hotelId);
  otherMgr = actor(u.id, 'manager', h2.id);
  const svc = { userId: u.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotelId } } as never;
  await hk.importRooms(svc, hotelId, [
    ...['101', '102', '103', '104', '105'].map((n) => ({ floor: '1. OG', number: n })),
    ...['201', '202', '203'].map((n) => ({ floor: '2. OG', number: n })),
  ]);
});

afterAll(async () => {
  await p.hotel.deleteMany({ where: { name: { startsWith: tag } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('housekeeping.* Orla tools (real database)', () => {
  it('set_occupancy: confirms the exact rooms, then writes them, marking departures and stayovers to clean', async () => {
    const prep = await prepared(setOccupancyTool, {
      day: TODAY,
      changes: [{ occupancy: 'departure', rooms: '101 bis 103' }, { occupancy: 'stayover', rooms: '2. OG' }],
    });
    expect(prep.args).toEqual({
      hotel_name: hotelName,
      day: TODAY,
      changes: [{ occupancy: 'departure', rooms: '101-103' }, { occupancy: 'stayover', rooms: '201-203' }],
    });
    const out = setOccupancyTool.compress(await setOccupancyTool.invoke(prep.args!, mgr));
    expect(out.summary).toContain('for 6 rooms');
    expect(await occ(TODAY)).toMatchObject({
      '101': 'DEPARTURE/UNCLEAN', '103': 'DEPARTURE/UNCLEAN', '201': 'STAYOVER/UNCLEAN', '203': 'STAYOVER/UNCLEAN',
    });
    // Written as Orla, for the audit trail.
    const events = await p.roomStatusEvent.findMany({ where: { room_day: { hotel_id: hotelId } } });
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.source === 'ORLA')).toBe(true);
  });

  it('set_occupancy: refuses before confirming when a room is not on the list', async () => {
    const prep = await prepared(setOccupancyTool, { day: TODAY, changes: [{ occupancy: 'departure', rooms: '104, 115' }] });
    expect(prep.args).toBeUndefined();
    expect(prep.refused?.message).toContain('115');
  });

  it("refuses another manager's hotel by name", async () => {
    const prep = await prepared(setOccupancyTool, { hotel_name: hotelName, day: TODAY, changes: [{ occupancy: 'vacant', rooms: '101' }] }, otherMgr);
    expect(prep.args).toBeUndefined();
    expect(await occ(TODAY)).toMatchObject({ '101': 'DEPARTURE/UNCLEAN' });
    expect(otherName).toBeTruthy();
  });

  // copy_occupancy was merged into set_occupancy (copy_previous_day) on
  // 2026-12-14, so these drive the path the model now uses.
  it('set_occupancy "same as yesterday": copies the day before exactly, with exceptions, and only what differs', async () => {
    const svc = { userId: mgr.userId, role: 'manager', scope: mgr.scope } as never;
    await hk.setOccupancy(svc, { hotel_id: hotelId, day: YESTERDAY, rooms: [
      { room: '101', occupancy: 'DEPARTURE' }, { room: '104', occupancy: 'ARRIVAL' }, { room: '105', occupancy: 'STAYOVER' },
    ] });
    const prep = await prepared(setOccupancyTool, { day: TODAY, copy_previous_day: true, except: [{ occupancy: 'vacant', rooms: '105' }] });
    // 101 is already DEPARTURE today, so it is not a change; 105's exception wins.
    expect(prep.args?.changes).toEqual([{ occupancy: 'arrival', rooms: '104' }, { occupancy: 'vacant', rooms: '105' }]);
    await setOccupancyTool.invoke(prep.args!, mgr);
    // The service's own rule: arrivals and vacant rooms need no cleaning.
    expect(await occ(TODAY)).toMatchObject({ '104': 'ARRIVAL/CLEAN', '105': 'VACANT/CLEAN', '101': 'DEPARTURE/UNCLEAN' });
    // Exact copy: run again, the only difference left is the exception.
    expect((await prepared(setOccupancyTool, { day: TODAY, copy_previous_day: true } as Parameters<typeof setOccupancyTool.invoke>[0])).args?.changes).toEqual([{ occupancy: 'stayover', rooms: '105' }]);
    // The old tool is hidden, and its own path still gives the same answer.
    expect(isRetired(copyOccupancyTool)).toBe(true);
    expect((await prepared(copyOccupancyTool, { day: TODAY } as Parameters<typeof copyOccupancyTool.invoke>[0])).args?.changes).toEqual([{ occupancy: 'stayover', rooms: '105' }]);
  });

  it('set_occupancy "same as yesterday": says there is nothing to copy rather than confirming an empty change', async () => {
    // Nothing was saved for the day before YESTERDAY.
    const prep = await prepared(setOccupancyTool, { day: YESTERDAY, copy_previous_day: true });
    expect(prep.args).toBeUndefined();
    expect(prep.refused?.message).toContain('No occupancy was saved');
  });

  it('set_occupancy asks for rooms when given neither a list nor "same as yesterday"', async () => {
    const prep = await prepared(setOccupancyTool, { day: TODAY });
    expect(prep.args).toBeUndefined();
    expect(prep.refused?.message).toMatch(/same as yesterday/);
  });

  it('set_room_status: sets named rooms and leaves the rest', async () => {
    const prep = await prepared(setRoomStatusTool, { day: TODAY, rooms: '202', status: 'out_of_order' as const });
    expect(prep.args).toMatchObject({ rooms: '202', status: 'out_of_order' });
    const out = setRoomStatusTool.compress(await setRoomStatusTool.invoke(prep.args!, mgr));
    expect(out.summary).toContain('out of order');
    expect(await occ(TODAY)).toMatchObject({ '202': 'STAYOVER/OUT_OF_ORDER', '201': 'STAYOVER/UNCLEAN' });
  });

  it('board_summary: counts and lists from the real board, and answers for one room', async () => {
    const all = boardSummaryTool.compress(await boardSummaryTool.invoke({}, mgr));
    expect(all.summary).toMatch(/3 departures/);
    // 202 is out of order, so not "to clean".
    expect(all.summary).toContain('To clean: 5 (101, 102, 103, 201, 203)');
    const one = boardSummaryTool.compress(await boardSummaryTool.invoke({ room: '202' }, mgr));
    expect(one.summary).toContain('Room 202 (2. OG)');
    expect(one.summary).toContain('out of order');
  });
});

/**
 * D24 (2026-12-23): a German turn gets German. The sentences come from the
 * housekeeping catalogue in the turn's language; the tests above run outside
 * a turn and stay English.
 */
describe('housekeeping.* replies in the turn language', () => {
  it('set_room_status: the result and the status word read German; room and date stay values', () => {
    const raw = { hotel: hotelName, day: TODAY, status: 'out_of_order', done: ['202'], failed: [] };
    const out = withReplyLanguage('de', () => setRoomStatusTool.compress(raw));
    expect(out.summary).toBe(`Im ${hotelName} für ${TODAY} auf „außer Betrieb“ gesetzt: 202.`);
    // Outside a turn, the same result is English.
    expect(setRoomStatusTool.compress(raw).summary).toContain('out of order');
  });

  it('a German refusal before confirming: a room not on the list', async () => {
    const prep = await withReplyLanguage('de', () =>
      prepared(setOccupancyTool, { day: TODAY, changes: [{ occupancy: 'departure', rooms: '104, 115' }] }));
    expect(prep.args).toBeUndefined();
    expect(prep.refused?.message).toMatch(/^Nicht auf der Zimmerliste von .*: 115\. Es wurde nichts geändert/);
  });
});

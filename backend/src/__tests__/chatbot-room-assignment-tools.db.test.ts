import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Orla's room assignment and ideal-minutes tools (owner, 2026-12-15) against
 * a REAL Postgres, called the way the orchestrator calls them: prepare (what
 * the confirmation shows), then invoke with the prepared arguments. Every
 * write is read back from the rows. Fictional data, tagged and deleted.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import type { Request } from 'express';
import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { todayInCalendarTimezone } from '../lib/utils.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { actorFromRequest, type ActorContext } from '../modules/chatbot/tools/actor.js';
import { assignRoomsTool, setRoomMinutesTool } from '../modules/chatbot/tools/definitions/housekeeping-assignment.tools.js';
import { boardSummaryTool } from '../modules/chatbot/tools/definitions/housekeeping.tools.js';
import { myRoomsTodayTool } from '../modules/chatbot/tools/definitions/housekeeping-worker.tools.js';
import { withReplyLanguage } from '../modules/chatbot/i18n/replies.js';

jest.setTimeout(90_000);
const p = getPrisma();
const hk = new HousekeepingService();
const tag = `hkassign${Date.now()}`;
const TODAY = todayInCalendarTimezone();
const today = new Date(`${TODAY}T00:00:00.000Z`);
const t = new Date(`${TODAY}T12:00:00Z`);
t.setUTCDate(t.getUTCDate() - 1);
const YESTERDAY = t.toISOString().slice(0, 10);

let hotelId = '', hotelName = '';
let mgr: ActorContext, otherMgr: ActorContext, adaActor: ActorContext;
let svcMgr: any;
let adaId = '', benId = '';
const roomId: Record<string, string> = {};

const actor = (userId: string, role: string, hotel: string) =>
  actorFromRequest({ auth: { userId, role, permissions: ROLE_PERMISSIONS[role.toUpperCase()] ?? [], scope: role === 'worker' ? null : { type: 'hotel', hotel_id: hotel } } } as unknown as Request);

async function prepared<A>(tool: { prepare?: (a: A, x: ActorContext) => Promise<unknown> }, args: A, who = mgr) {
  return (await tool.prepare!(args, who)) as { args?: A & { summary?: string }; refused?: { code: string; message: string }; options?: string[] };
}
const summaryOf = (tool: { compress: (r: unknown) => { summary: string } }, raw: unknown) => tool.compress(raw).summary;
const rowOf = (num: string, day = today) => p.roomDay.findFirst({ where: { room_id: roomId[num]!, day } });
const mk = (role: string, first: string, last = 'Beispiel') =>
  p.user.create({ data: { email: `${tag}-${first}-${last}@example.invalid`, password_hash: 'x', first_name: first, last_name: last, role: role as never } });

beforeAll(async () => {
  const g = await p.hotelGroup.create({ data: { name: `${tag} Gruppe` } });
  const h = await p.hotel.create({ data: { name: `${tag} Lindenhof`, city: 'Berlin', address: 'Teststr. 1', hotel_group_id: g.id } });
  const h2 = await p.hotel.create({ data: { name: `${tag} Ahornhaus`, city: 'Berlin', address: 'Teststr. 2' } });
  hotelId = h.id;
  hotelName = h.name;
  const m = await mk('MANAGER', 'Mona', 'Testperson');
  mgr = actor(m.id, 'manager', hotelId);
  otherMgr = actor(m.id, 'manager', h2.id);
  svcMgr = { userId: m.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotelId } };
  const [ada, ben, ada2] = await Promise.all([mk('WORKER', 'Ada'), mk('WORKER', 'Ben'), mk('WORKER', 'Ada', 'Zweite')]);
  adaId = ada.id;
  benId = ben.id;
  adaActor = actor(ada.id, 'worker', hotelId);
  // Both Adas and Ben are on the roster here, so "Ada" alone is ambiguous.
  let e = 0;
  for (const w of [ada, ben, ada2]) {
    await p.employmentRecord.create({
      data: { user_id: w.id, employee_id: `${tag}-${++e}`, job_title: 'x', start_date: new Date('2026-01-01'), status: 'ACTIVE', hotel_group_id: g.id, primary_hotel_id: h.id, employment_type: 'FULL_TIME' },
    });
    await p.workerAssignment.create({ data: { worker_id: w.id, hotel_id: hotelId, assigned_by_id: m.id, day: today, status: 'IN_PROGRESS', started_at: new Date(Date.now() - 3600e3) } });
  }
  await hk.importRooms(svcMgr, hotelId, [
    ...['101', '102', '103', '104', '105'].map((n) => ({ floor: '1. OG', number: n })),
    ...['201', '202', '203'].map((n) => ({ floor: '2. OG', number: n })),
  ]);
  for (const r of await p.hotelRoom.findMany({ where: { hotel_id: hotelId } })) roomId[r.number] = r.id;
  await hk.setOccupancy(svcMgr, { hotel_id: hotelId, rooms: Object.keys(roomId).map((room) => ({ room, occupancy: 'DEPARTURE' as const })) });
});

afterAll(async () => {
  await p.employmentRecord.deleteMany({ where: { employee_id: { startsWith: tag } } });
  await p.hotel.deleteMany({ where: { name: { startsWith: tag } } });
  await p.hotelGroup.deleteMany({ where: { name: { startsWith: tag } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('housekeeping.set_room_minutes (real database)', () => {
  it('"each room takes half an hour": parsed in code, previewed, then written to every room', async () => {
    const prep = await prepared(setRoomMinutesTool, { duration: 'each room takes half an hour', all_rooms: true });
    expect(prep.args?.summary).toMatch(/Set 30 min for all 8 rooms/);
    expect(prep.args?.summary).toMatch(/already finished keep/);
    const raw = await setRoomMinutesTool.invoke(prep.args!, mgr);
    expect(summaryOf(setRoomMinutesTool, raw)).toBe(`8 rooms at ${hotelName} now take 30 min.`);
    expect((await p.hotelRoom.findMany({ where: { hotel_id: hotelId } })).every((r) => r.ideal_minutes === 30)).toBe(true);
  });

  it('German, one floor; and the hotel default', async () => {
    const prep = await prepared(setRoomMinutesTool, { duration: '40 Minuten', rooms: '2. OG' });
    expect(prep.args?.rooms).toBe('201, 202, 203');
    await setRoomMinutesTool.invoke(prep.args!, mgr);
    expect((await p.hotelRoom.findUniqueOrThrow({ where: { id: roomId['202']! } })).ideal_minutes).toBe(40);
    expect((await p.hotelRoom.findUniqueOrThrow({ where: { id: roomId['101']! } })).ideal_minutes).toBe(30);
    const d = await prepared(setRoomMinutesTool, { duration: '25 min', as_default: true });
    await setRoomMinutesTool.invoke(d.args!, mgr);
    expect((await p.hotel.findUniqueOrThrow({ where: { id: hotelId } })).default_room_minutes).toBe(25);
  });

  it('refuses rather than guesses: unreadable time, unknown room, no rooms named, another hotel', async () => {
    expect((await prepared(setRoomMinutesTool, { duration: 'not long', all_rooms: true })).refused?.code).toBe('NEEDS_INPUT');
    expect((await prepared(setRoomMinutesTool, { duration: '30 min', rooms: '999' })).refused?.message).toMatch(/Not on .* 999/);
    expect((await prepared(setRoomMinutesTool, { duration: '30 min' })).refused?.code).toBe('NEEDS_INPUT');
    // Review 2026-12-15: `.toBeDefined()` passed on ANY refusal. Pin that it
    // is the hotel that is refused, and that nothing could be confirmed.
    const other = await prepared(setRoomMinutesTool, { hotel_name: hotelName, duration: '30 min', all_rooms: true }, otherMgr);
    expect(other.args).toBeUndefined();
    expect(other.refused?.message).toMatch(/hotel/i);
    expect(other.refused?.message).not.toMatch(/minute|duration/i);
  });
});

describe('housekeeping.assign_rooms (real database)', () => {
  it('"give Ben rooms 101-103": exact rooms and planned time shown, then written', async () => {
    const prep = await prepared(assignRoomsTool, { day: TODAY, worker_name: 'Ben', rooms: '101 bis 103' });
    expect(prep.args).toMatchObject({ hotel_name: hotelName, worker_name: 'Ben Beispiel', rooms: '101, 102, 103' });
    expect(prep.args?.summary).toBe(`Give 101-103 (3 rooms · 1h 30m) to Ben Beispiel today at ${hotelName}. Rooms not yet started move to them from anyone else.`);
    const raw = await assignRoomsTool.invoke(prep.args!, mgr);
    expect(summaryOf(assignRoomsTool, raw)).toBe(`Ben Beispiel has 101, 102, 103 today at ${hotelName}.`);
    for (const n of ['101', '102', '103']) expect((await rowOf(n))!.assigned_to_id).toBe(benId);
  });

  it('two cleaners called Ada: asks which, with both as choices, and writes nothing', async () => {
    const prep = await prepared(assignRoomsTool, { day: TODAY, worker_name: 'Ada', rooms: '104' });
    expect(prep.refused?.code).toBe('AMBIGUOUS');
    expect(prep.options?.join('|')).toMatch(/Ada Beispiel.*\|.*Ada Zweite|Ada Zweite.*\|.*Ada Beispiel/);
    expect((await rowOf('104'))!.assigned_to_id).toBeNull();
  });

  it('move = give to the new cleaner; a started room is reported, not moved', async () => {
    await hk.startRoom({ userId: benId, role: 'worker' } as never, roomId['103']!);
    const prep = await prepared(assignRoomsTool, { day: TODAY, worker_name: 'Ada Beispiel', rooms: '102, 103' });
    const raw = await assignRoomsTool.invoke(prep.args!, mgr);
    expect(summaryOf(assignRoomsTool, raw)).toBe(`Ada Beispiel has 102 today at ${hotelName}. Not changed: 103 (Ben Beispiel is cleaning it).`);
    expect((await rowOf('102'))!.assigned_to_id).toBe(adaId);
    expect((await rowOf('103'))!.assigned_to_id).toBe(benId);
    await hk.cancelStart({ userId: benId, role: 'worker' } as never, roomId['103']!);
  });

  it('"take 101 off Ben": only rooms he holds; then open to anyone', async () => {
    const wrong = await prepared(assignRoomsTool, { day: TODAY, action: 'unassign', worker_name: 'Ben', rooms: '102' });
    expect(wrong.refused?.message).toMatch(/Ben Beispiel does not have 102/);
    const prep = await prepared(assignRoomsTool, { day: TODAY, action: 'unassign', worker_name: 'Ben', rooms: '101' });
    const raw = await assignRoomsTool.invoke(prep.args!, mgr);
    expect(summaryOf(assignRoomsTool, raw)).toMatch(/Taken off Ben Beispiel today .*: 101\. Any cleaner on shift can take them now\./);
    expect((await rowOf('101'))!.assigned_to_id).toBeNull();
  });

  it('"give the open rooms to Ada Zweite" picks exactly the unassigned, unstarted rooms', async () => {
    const prep = await prepared(assignRoomsTool, { day: TODAY, worker_name: 'Ada Zweite', rooms: 'all unassigned' });
    expect(prep.args?.rooms).toBe('101, 104, 105, 201, 202, 203');
  });

  it('refuses a time outside 1 min .. 10 h, and an impossibly long room list', async () => {
    expect((await prepared(setRoomMinutesTool, { duration: '11 hours', all_rooms: true })).refused?.message).toMatch(/10 h|600|between|from 1/i);
    const many = await prepared(assignRoomsTool, { day: TODAY, worker_name: 'Ben', rooms: '1-400' });
    expect(many.args).toBeUndefined();
    expect(many.refused).toBeTruthy();
  });

  it('refuses: unknown room, no rooms, a manager of another hotel', async () => {
    expect((await prepared(assignRoomsTool, { day: TODAY, worker_name: 'Ben', rooms: '999' })).refused?.message).toMatch(/999/);
    expect((await prepared(assignRoomsTool, { day: TODAY, worker_name: 'Ben' })).refused?.code).toBe('NEEDS_INPUT');
    const other = await prepared(assignRoomsTool, { hotel_name: hotelName, day: TODAY, worker_name: 'Ben', rooms: '101' }, otherMgr);
    expect(other.args).toBeUndefined();
    expect(other.refused?.message).toMatch(/hotel/i);
  });

  it('"same rooms as yesterday": copies onto today, skipping rooms already assigned', async () => {
    const y = new Date(`${YESTERDAY}T00:00:00.000Z`);
    await p.roomDay.createMany({ data: [{ room_id: roomId['201']!, hotel_id: hotelId, day: y, assigned_to_id: benId }, { room_id: roomId['102']!, hotel_id: hotelId, day: y, assigned_to_id: benId }] });
    const prep = await prepared(assignRoomsTool, { day: TODAY, copy_previous_day: true });
    expect(prep.args?.summary).toMatch(/Copy .* room assignments .* onto today/);
    const raw = await assignRoomsTool.invoke(prep.args!, mgr);
    expect(summaryOf(assignRoomsTool, raw)).toMatch(/Ben Beispiel 201.*Not changed: 102 \(already assigned that day\)/);
    expect((await rowOf('201'))!.assigned_to_id).toBe(benId);
    expect((await rowOf('102'))!.assigned_to_id).toBe(adaId);
  });
});

describe('reads: board_summary and my_rooms_today know assignments, minutes and earned time', () => {
  it('board_summary: per-cleaner load and one room\'s assignee and ideal time', async () => {
    const raw = await boardSummaryTool.invoke({}, mgr);
    const s = summaryOf(boardSummaryTool, raw);
    expect(s).toMatch(/Ben Beispiel: 2 rooms assigned \(1h 10m planned\), 0 finished\./);
    expect(s).toMatch(/Ada Beispiel: 1 room assigned \(30 min planned\), 0 finished\./);
    expect(s).toMatch(/Unassigned and still to clean: 101, 104, 105, 202, 203\./);
    const one = summaryOf(boardSummaryTool, await boardSummaryTool.invoke({ room: '202' }, mgr));
    expect(one).toMatch(/Not assigned to anyone\. Ideal time 40 min\./);
  });

  it('my_rooms_today: the cleaner hears their own rooms with times first, never a colleague\'s reserved room as next', async () => {
    const raw = await myRoomsTodayTool.invoke({}, adaActor);
    const s = summaryOf(myRoomsTodayTool, raw);
    expect(s).toMatch(/^Your rooms to clean: 102 \(30 min\) -- 30 min in all\./);
    expect(s).not.toMatch(/\b(103|201)\b/);
    // Review 2026-12-15: the line above also passes if every open room is
    // dropped. Open rooms nobody holds must still be offered.
    expect(s).toMatch(/\b101\b/);
  });
});

/** D24 (2026-12-23): a German turn gets German; outside a turn, English. */
describe('room assignment replies in the turn language', () => {
  it('set_room_minutes result reads German', () => {
    const summary = withReplyLanguage('de', () => setRoomMinutesTool.compress({ hotel: hotelName, minutes: 30, rooms: 3, as_default: false }).summary);
    expect(summary).toMatch(new RegExp(`^3 Zimmer im ${hotelName} dauern jetzt `));
  });

  it('a German refusal: a room time outside 1 min .. 10 h', async () => {
    const prep = await withReplyLanguage('de', () => prepared(setRoomMinutesTool, { duration: '11 hours', all_rooms: true }));
    expect(prep.args).toBeUndefined();
    expect(prep.refused?.message).toBe('Eine Zimmerzeit muss zwischen 1 Minute und 10 Stunden liegen.');
  });
});

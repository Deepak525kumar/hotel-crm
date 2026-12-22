import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Two room-board rules from the 2026-12-20 full-traversal audit (C9).
 *
 * HK-1: Start did not apply the "shift has not started" rule that Finish
 * applies (Finish logs the room through rooms/service.ts), so a future-dated
 * check-in let a cleaner claim a room and then never finish it.
 *
 * HK-2 / D10 / D23: a room started and finished seconds apart was credited
 * its full ideal minutes with nothing saying so. It is still credited (the
 * 2026-12-15 decision stands) but the board now flags it too_fast when it
 * took under 25 % of ideal -- to managers and checkers, and to the cleaner on
 * their own rooms only, the same visibility as actual_minutes.
 *
 * Real Postgres, fictional tagged data.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { todayInCalendarTimezone } from '../lib/utils.js';

jest.setTimeout(60_000);

const p = getPrisma();
const hk = new HousekeepingService();
const tag = `hkw${Date.now()}`;
const today = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
type Actor = { userId: string; role: string; scope?: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
let hotelId = '';
let mgr: Actor, early: Actor, late: Actor, other: Actor;
const roomId: Record<string, string> = {};

const mkUser = (role: string, name: string) =>
  p.user.create({ data: { email: `${tag}-${name}@example.invalid`, password_hash: 'x', first_name: name, last_name: 'Testperson', role: role as never } });
const shift = (workerId: string, startedAt: Date) =>
  p.workerAssignment.create({
    data: { worker_id: workerId, hotel_id: hotelId, assigned_by_id: mgr.userId, day: today, status: 'IN_PROGRESS', started_at: startedAt },
  });
const boardRoom = async (who: Actor, num: string) =>
  (await hk.board(who, { hotel_id: hotelId })).floors.flatMap((f) => f.rooms).find((r) => r.number === num)!;

beforeAll(async () => {
  hotelId = (await p.hotel.create({ data: { name: `${tag} East`, city: 'Berlin', address: 'Teststr. 1' } })).id;
  const admin = await mkUser('ADMIN', 'Ada');
  mgr = { userId: admin.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotelId } };
  const [a, b, c] = await Promise.all([mkUser('WORKER', 'Early'), mkUser('WORKER', 'Late'), mkUser('WORKER', 'Other')]);
  early = { userId: a.id, role: 'worker' };
  late = { userId: b.id, role: 'worker' };
  other = { userId: c.id, role: 'worker' };
  await shift(early.userId, new Date(Date.now() - 3600e3));
  await shift(late.userId, new Date(Date.now() + 30 * 60e3)); // checked in for a shift that starts in 30 min
  await shift(other.userId, new Date(Date.now() - 3600e3));
  await hk.importRooms(mgr, hotelId, ['101', '102', '103'].map((n) => ({ floor: '1. OG', number: n })));
  for (const r of await p.hotelRoom.findMany({ where: { hotel_id: hotelId } })) roomId[r.number] = r.id;
  await p.hotelRoom.updateMany({ where: { hotel_id: hotelId }, data: { ideal_minutes: 40 } });
  await hk.setOccupancy(mgr, { hotel_id: hotelId, rooms: ['101', '102', '103'].map((room) => ({ room, occupancy: 'DEPARTURE' as const })) });
});

afterAll(async () => {
  await p.hotel.deleteMany({ where: { id: hotelId } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('HK-1: no starting a room before the shift starts', () => {
  it('refuses, and the room stays unclaimed', async () => {
    await expect(hk.startRoom(late, roomId['101']!)).rejects.toThrow(/shift has not started/);
    const row = await p.roomDay.findFirst({ where: { room_id: roomId['101']!, day: today } });
    expect(row).toMatchObject({ cleaning_status: 'UNCLEAN', cleaned_by_id: null });
  });

  it('a cleaner whose shift has started can start it', async () => {
    expect((await hk.startRoom(early, roomId['101']!)).cleaning_status).toBe('IN_PROGRESS');
  });
});

describe('HK-2: a too-fast clean is flagged, and still credited', () => {
  it('finished in seconds against 40 ideal minutes: too_fast, credit unchanged', async () => {
    await hk.finishRoom(early, roomId['101']!);
    const r = await boardRoom(mgr, '101');
    expect(r.actual_minutes).toBe(1);
    expect(r.ideal_minutes).toBe(40);
    expect(r.too_fast).toBe(true);
  });

  it('a plausible clean (here 15 of 40 minutes) is not flagged', async () => {
    await hk.startRoom(early, roomId['102']!);
    await p.roomDay.updateMany({ where: { room_id: roomId['102']!, day: today }, data: { cleaning_started_at: new Date(Date.now() - 15 * 60e3) } });
    await hk.finishRoom(early, roomId['102']!);
    const r = await boardRoom(mgr, '102');
    expect(r.actual_minutes).toBe(15);
    expect(r.too_fast).toBe(false);
  });

  it('the cleaner sees the flag on their own room, a colleague does not', async () => {
    expect((await boardRoom(early, '101')).too_fast).toBe(true);
    const seen = await boardRoom(other, '101');
    expect(seen.actual_minutes).toBeNull();
    expect(seen.too_fast).toBe(false);
  });
});

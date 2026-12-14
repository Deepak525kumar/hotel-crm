import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Room board state machine against a REAL Postgres (ADR-076).
 *
 * CI runs this suite with a migrated database (ci.yml "Prisma migrate (test
 * DB)"); locally it uses backend/.env's DATABASE_URL. Fictional data only,
 * tagged and deleted afterwards.
 *
 * Written after the 2026-12-13 hardening review, which found that every
 * stuck-room bug in the first version would have passed CI: the only tests
 * then were static route-gate checks. Each case below is one of those bugs,
 * or the rule that replaced it, verified by reading the rows back -- a 200
 * is not evidence here.
 */

jest.mock('../lib/logger.js', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { todayInCalendarTimezone } from '../lib/utils.js';

jest.setTimeout(60_000);

const p = getPrisma();
const hk = new HousekeepingService();
const tag = `hkt${Date.now()}`;
const today = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
const yesterday = new Date(today);
yesterday.setUTCDate(yesterday.getUTCDate() - 1);

type Actor = { userId: string; role: string; scope?: any };
let hotelId = '';
let otherHotelId = '';
let mgr: Actor, mgrOther: Actor, w1: Actor, w2: Actor, wHome: Actor, wNight: Actor, chk: Actor;
const roomId: Record<string, string> = {};

const rowOf = (num: string, day = today) =>
  p.roomDay.findFirst({ where: { room_id: roomId[num]!, day } });

async function mkUser(role: string, name: string) {
  return p.user.create({
    data: { email: `${tag}-${name}@example.invalid`, password_hash: 'x', first_name: name, last_name: 'Testperson', role: role as never },
  });
}

async function shift(workerId: string, opts: { day?: Date; status?: 'IN_PROGRESS' | 'COMPLETED' | 'CONFIRMED'; hotel?: string } = {}) {
  const status = opts.status ?? 'IN_PROGRESS';
  return p.workerAssignment.create({
    data: {
      worker_id: workerId,
      hotel_id: opts.hotel ?? hotelId,
      assigned_by_id: mgr.userId,
      day: opts.day ?? today,
      status,
      started_at: status === 'CONFIRMED' ? null : new Date(Date.now() - 3600e3),
      completed_at: status === 'COMPLETED' ? new Date(Date.now() - 1800e3) : null,
    },
  });
}

beforeAll(async () => {
  const h = await p.hotel.create({ data: { name: `${tag} East`, city: 'Berlin', address: 'Teststr. 1' } });
  const h2 = await p.hotel.create({ data: { name: `${tag} West`, city: 'Berlin', address: 'Teststr. 2' } });
  hotelId = h.id;
  otherHotelId = h2.id;
  const admin = await mkUser('ADMIN', 'Ada');
  mgr = { userId: admin.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotelId } };
  mgrOther = { userId: admin.id, role: 'manager', scope: { type: 'hotel', hotel_id: otherHotelId } };
  const [a, b, c, d, e] = await Promise.all([mkUser('WORKER', 'Mira'), mkUser('WORKER', 'Jonas'), mkUser('WORKER', 'Gone'), mkUser('WORKER', 'Nachtschicht'), mkUser('CHECKER', 'Kira')]);
  w1 = { userId: a.id, role: 'worker' };
  w2 = { userId: b.id, role: 'worker' };
  wHome = { userId: c.id, role: 'worker' };
  wNight = { userId: d.id, role: 'worker' };
  chk = { userId: e.id, role: 'checker' };
  await shift(w1.userId);
  await shift(w2.userId);
  await shift(wHome.userId, { status: 'COMPLETED' });
  await shift(wNight.userId, { day: yesterday });
  await shift(chk.userId);
  await hk.importRooms(mgr, hotelId, ['101', '102', '103', '104', '105', '106', '201', '202'].map((n) => ({ floor: n.startsWith('1') ? '1. OG' : '2. OG', number: n })));
  for (const r of await p.hotelRoom.findMany({ where: { hotel_id: hotelId } })) roomId[r.number] = r.id;
});

afterAll(async () => {
  await p.hotel.deleteMany({ where: { id: { in: [hotelId, otherHotelId] } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('room board (real database)', () => {
  it('a room nobody has said anything about is null, not "clean"', async () => {
    const board = await hk.board(mgr, { hotel_id: hotelId });
    const r = board.floors.flatMap((f) => f.rooms).find((x) => x.number === '101')!;
    expect(r.cleaning_status).toBeNull();
    expect(r.occupancy).toBeNull();
    expect(board.floors[0]!.counts.not_set).toBeGreaterThan(0);
  });

  it('occupancy marks departures/stayovers unclean and reports unknown rooms', async () => {
    const res = await hk.setOccupancy(mgr, {
      hotel_id: hotelId,
      rooms: [
        { room: '101', occupancy: 'DEPARTURE' }, { room: '102', occupancy: 'STAYOVER' }, { room: '103', occupancy: 'DEPARTURE' },
        { room: '104', occupancy: 'DEPARTURE' }, { room: '105', occupancy: 'DEPARTURE' }, { room: '106', occupancy: 'DEPARTURE' },
        { room: '201', occupancy: 'VACANT' }, { room: '999', occupancy: 'DEPARTURE' },
      ],
    });
    expect(res.unknown).toEqual(['999']);
    expect((await rowOf('101'))!.cleaning_status).toBe('UNCLEAN');
    expect((await rowOf('201'))!.cleaning_status).toBe('CLEAN');
  });

  it('a manager scoped to another hotel is refused', async () => {
    await expect(hk.setOccupancy(mgrOther, { hotel_id: hotelId, rooms: [{ room: '101', occupancy: 'VACANT' }] })).rejects.toThrow(/scope/);
    await expect(hk.board(mgrOther, { hotel_id: hotelId })).rejects.toThrow(/scope/);
  });

  it('claim: second cleaner told who has it; same cleaner repeat is harmless', async () => {
    await hk.startRoom(w1, roomId['101']!);
    await expect(hk.startRoom(w2, roomId['101']!)).rejects.toThrow(/being cleaned by Mira Testperson/);
    expect((await hk.startRoom(w1, roomId['101']!)).cleaning_status).toBe('IN_PROGRESS');
  });

  it('two Starts at the same instant: exactly one wins', async () => {
    const results = await Promise.allSettled([hk.startRoom(w1, roomId['104']!), hk.startRoom(w2, roomId['104']!)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const row = await rowOf('104');
    expect(row!.cleaning_status).toBe('IN_PROGRESS');
    expect([w1.userId, w2.userId]).toContain(row!.cleaned_by_id);
    await hk.cancelStart({ userId: row!.cleaned_by_id!, role: 'worker' }, roomId['104']!);
  });

  it('a cleaner who has checked out cannot start rooms', async () => {
    await expect(hk.startRoom(wHome, roomId['102']!)).rejects.toThrow(/Check in/);
  });

  it('finish writes exactly one RoomLog and moves the room to inspection', async () => {
    const res = await hk.finishRoom(w1, roomId['101']!);
    const row = await rowOf('101');
    expect(row!.cleaning_status).toBe('INSPECTION');
    expect(row!.room_log_id).toBe(res.room_log_id);
    expect(await p.roomLog.count({ where: { hotel_id: hotelId, room_key: '101' } })).toBe(1);
  });

  it('re-clean: manager sends it back, cleaner restarts, Finish reuses the day\'s log', async () => {
    await hk.setStatus(mgr, roomId['101']!, { status: 'UNCLEAN' });
    const back = await rowOf('101');
    expect(back!.cleaned_by_id).toBeNull();
    expect(back!.cleaning_finished_at).toBeNull();
    await hk.startRoom(w2, roomId['101']!);
    await hk.finishRoom(w2, roomId['101']!);
    expect((await rowOf('101'))!.cleaning_status).toBe('INSPECTION');
    expect(await p.roomLog.count({ where: { hotel_id: hotelId, room_key: '101' } })).toBe(1);
  });

  it('a retried Finish whose first attempt died after logging links that log', async () => {
    await hk.startRoom(w1, roomId['103']!);
    const shiftRow = await p.workerAssignment.findFirstOrThrow({ where: { worker_id: w1.userId, day: today } });
    // The first attempt got as far as the RoomLog and no further.
    await p.roomLog.create({ data: { assignment_id: shiftRow.id, hotel_id: hotelId, worker_id: w1.userId, day: today, room_number: '103', room_key: '103' } });
    const res = await hk.finishRoom(w1, roomId['103']!);
    expect((await rowOf('103'))!.room_log_id).toBe(res.room_log_id);
    expect(await p.roomLog.count({ where: { hotel_id: hotelId, room_key: '103' } })).toBe(1);
  });

  it('a manager override mid-clean is reported to the cleaner, never a fake success', async () => {
    await hk.startRoom(w1, roomId['105']!);
    await hk.setStatus(mgr, roomId['105']!, { status: 'OUT_OF_ORDER' });
    const row = await rowOf('105');
    expect(row!.cleaned_by_id).toBeNull();
    await expect(hk.finishRoom(w1, roomId['105']!)).rejects.toThrow(/Start room 105/);
  });

  it('a room typed in the old flow shows on the board and blocks Start', async () => {
    const s2 = await p.workerAssignment.findFirstOrThrow({ where: { worker_id: w2.userId, day: today } });
    await p.roomLog.create({ data: { assignment_id: s2.id, hotel_id: hotelId, worker_id: w2.userId, day: today, room_number: '102', room_key: '102' } });
    const board = await hk.board(mgr, { hotel_id: hotelId });
    const r = board.floors.flatMap((f) => f.rooms).find((x) => x.number === '102')!;
    expect(r.cleaning_status).toBe('INSPECTION');
    expect(r.from_typed_log).toBe(true);
    expect(r.cleaned_by?.name).toBe('Jonas Testperson');
    await expect(hk.startRoom(w1, roomId['102']!)).rejects.toThrow(/already logged today by Jonas/);
  });

  it('re-saving occupancy never undoes work or a manual status, and reverts a mistaken departure', async () => {
    await hk.setStatus(mgr, roomId['202']!, { status: 'CLEAN' }); // set by hand
    await hk.setOccupancy(mgr, {
      hotel_id: hotelId,
      rooms: [
        { room: '101', occupancy: 'DEPARTURE' }, // in inspection
        { room: '202', occupancy: 'DEPARTURE' }, // manager said clean by hand
        { room: '106', occupancy: 'VACANT' }, // was a mistaken departure, untouched
      ],
    });
    expect((await rowOf('101'))!.cleaning_status).toBe('INSPECTION');
    expect((await rowOf('202'))!.cleaning_status).toBe('CLEAN');
    expect((await rowOf('106'))!.cleaning_status).toBe('CLEAN');
  });

  it('DND: a worker cannot release a colleague\'s claim or hide a finished room', async () => {
    await hk.setOccupancy(mgr, { hotel_id: hotelId, rooms: [{ room: '106', occupancy: 'DEPARTURE' }] });
    await hk.startRoom(w1, roomId['106']!);
    await expect(hk.setStatus(w2, roomId['106']!, { status: 'DND' })).rejects.toThrow(/nobody has started/);
    expect((await rowOf('106'))!.cleaned_by_id).toBe(w1.userId);
    await expect(hk.setStatus(w2, roomId['101']!, { status: 'DND' })).rejects.toThrow(/nobody has started/);
    await hk.cancelStart(w1, roomId['106']!);
    await hk.setStatus(w2, roomId['106']!, { status: 'DND' });
    await hk.setStatus(w2, roomId['106']!, { status: 'UNCLEAN' });
    expect((await rowOf('106'))!.cleaning_status).toBe('UNCLEAN');
  });

  it('night shift: started and finished on the shift\'s day, whatever the clock says', async () => {
    await hk.setOccupancy(mgr, { hotel_id: hotelId, day: yesterday.toISOString().slice(0, 10), rooms: [{ room: '201', occupancy: 'DEPARTURE' }] });
    const s = await hk.startRoom(wNight, roomId['201']!);
    expect(s.day).toBe(yesterday.toISOString().slice(0, 10));
    await hk.finishRoom(wNight, roomId['201']!);
    expect((await rowOf('201', yesterday))!.cleaning_status).toBe('INSPECTION');
    const board = await hk.board(wNight, {});
    expect(board.day).toBe(yesterday.toISOString().slice(0, 10));
  });

  it('checkers see the inspection queue and cannot set CLEAN directly', async () => {
    const board = await hk.board(chk, { status: 'INSPECTION' });
    // 201 was finished on last night's shift and never inspected. Until
    // 2026-12-15 it vanished from today's queue for good (the inspection
    // "deadlock"); it is now carried over, marked with the day it was cleaned.
    const rooms = board.floors.flatMap((f) => f.rooms);
    expect(rooms.map((r) => r.number).sort()).toEqual(['101', '102', '103', '201']);
    expect(rooms.find((r) => r.number === '201')?.carried_over_from).toBe(yesterday.toISOString().slice(0, 10));
    expect(rooms.find((r) => r.number === '101')?.carried_over_from).toBeUndefined();
    await expect(hk.setStatus(chk, roomId['201']!, { status: 'CLEAN' })).rejects.toThrow(/checking/);
  });

  it('nobody sets a flow-only status by hand; days far away are refused', async () => {
    await expect(hk.setStatus(mgr, roomId['201']!, { status: 'INSPECTION' })).rejects.toThrow(/starting or finishing/);
    await expect(hk.setOccupancy(mgr, { hotel_id: hotelId, day: '2030-01-01', rooms: [{ room: '101', occupancy: 'VACANT' }] })).rejects.toThrow(/days ahead/);
    await expect(hk.board(w1, { day: '2020-01-01' })).rejects.toThrow(/shift you are on/);
  });

  it('every status change left an event', async () => {
    const events = await p.roomStatusEvent.count({ where: { room_day: { hotel_id: hotelId } } });
    expect(events).toBeGreaterThanOrEqual(20);
  });

  it('a 1500-room hotel imports and saves occupancy inside the transaction timeout', async () => {
    const rooms = Array.from({ length: 1500 }, (_, i) => ({ floor: `F${Math.floor(i / 100)}`, number: `B${i}` }));
    const t0 = Date.now();
    const imp = await hk.importRooms(mgrOther, otherHotelId, rooms);
    const occ = await hk.setOccupancy(mgrOther, { hotel_id: otherHotelId, rooms: rooms.map((r) => ({ room: r.number, occupancy: 'DEPARTURE' as const })) });
    expect(imp.created).toBe(1500);
    expect(occ.marked_unclean).toBe(1500);
    expect(Date.now() - t0).toBeLessThan(20_000);
    expect(await p.roomStatusEvent.count({ where: { room_day: { hotel_id: otherHotelId } } })).toBe(1500);
  });
});

describe('daily reminder: hotels with no occupancy today (real database)', () => {
  it('lists a hotel with rooms and nothing set today, and drops it once anything is set', async () => {
    // Its own hotel: the 1500-room case above already set today on the others.
    const h = await p.hotel.create({ data: { name: `${tag} Nord`, city: 'Berlin', address: 'Teststr. 3' } });
    const m: Actor = { userId: mgr.userId, role: 'regional_manager', scope: { type: 'hotel', hotel_id: h.id } };
    try {
      expect((await hk.todayPrompt(m)).hotels).toEqual([]); // no room list yet: nothing to remind about
      await hk.importRooms(m, h.id, [{ floor: 'EG', number: '1' }, { floor: 'EG', number: '2' }]);
      expect((await hk.todayPrompt(m)).hotels).toEqual([{ id: h.id, name: h.name, yesterday_set: false }]);
      await hk.setOccupancy(m, { hotel_id: h.id, rooms: [{ room: '1', occupancy: 'VACANT' }] });
      expect((await hk.todayPrompt(m)).hotels).toEqual([]);
    } finally {
      await p.hotel.delete({ where: { id: h.id } });
    }
  });

  it('never reminds an admin, and refuses a worker', async () => {
    expect((await hk.todayPrompt({ userId: mgr.userId, role: 'admin' })).hotels).toEqual([]);
    await expect(hk.todayPrompt(w1)).rejects.toThrow();
  });
});

// Review 2026-12-14: a worker checked in at two hotels -- yesterday's shift
// never checked out, today's started (one shift per worker per day) -- got { hotel: null }, and the worker app read that as "check in
// first" while they stood in a checked-in shift.
describe('room board for a worker checked in at two hotels (real database)', () => {
  it('opens the hotel of today\'s shift, not the one left open yesterday', async () => {
    const u = await mkUser('WORKER', 'Zweihotel');
    const two: Actor = { userId: u.id, role: 'worker' };
    await shift(two.userId, { hotel: otherHotelId, day: yesterday }); // West, never checked out
    await shift(two.userId); // East, today
    const board = await hk.board(two, {});
    expect(board.hotel?.id).toBe(hotelId);
    expect(board.hotels.map((h) => h.id).sort()).toEqual([hotelId, otherHotelId].sort());
    expect(board.floors.length).toBeGreaterThan(0);
  });
});

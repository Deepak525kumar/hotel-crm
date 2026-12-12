import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * The calendar's daily shift summary, connected to the room board (owner,
 * 2026-12-13), against a REAL Postgres. Pins the owner's definitions and the
 * fallback for hotels not yet on the board. Fictional data only.
 */
jest.mock('../lib/logger.js', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { ShiftSummaryService } from '../modules/calendar/shift-summary/service.js';
import { todayInCalendarTimezone } from '../lib/utils.js';

jest.setTimeout(60_000);
const p = getPrisma();
const tag = `sumt${Date.now()}`;
const TODAY = todayInCalendarTimezone();
const day = new Date(`${TODAY}T00:00:00.000Z`);
const svc = new ShiftSummaryService();
let boardHotel = '';
let manualHotel = '';
let mgrId = '';

beforeAll(async () => {
  boardHotel = (await p.hotel.create({ data: { name: `${tag} Birke`, city: 'Berlin', address: 'Teststr. 1' } })).id;
  manualHotel = (await p.hotel.create({ data: { name: `${tag} Eiche`, city: 'Berlin', address: 'Teststr. 2' } })).id;
  const mk = (n: string, role: string) => p.user.create({ data: { email: `${tag}-${n}@example.invalid`, password_hash: 'x', first_name: n, last_name: 'Testperson', role: role as never } });
  const m = await mk('Mara', 'MANAGER');
  mgrId = m.id;
  const workers = await Promise.all(['Ada', 'Ben', 'Cem', 'Dio'].map((n) => mk(n, 'WORKER')));
  const shift = (w: string, hotel: string, status: string) =>
    p.workerAssignment.create({ data: { worker_id: w, hotel_id: hotel, assigned_by_id: m.id, day, status: status as never } });
  await shift(workers[0]!.id, boardHotel, 'CONFIRMED');
  await shift(workers[1]!.id, boardHotel, 'IN_PROGRESS');
  await shift(workers[2]!.id, boardHotel, 'CANCELLED'); // not working
  await shift(workers[3]!.id, manualHotel, 'COMPLETED');

  const hk = new HousekeepingService();
  const actor = { userId: m.id, role: 'manager', scope: { type: 'hotel', hotel_id: boardHotel } } as never;
  await hk.importRooms(actor, boardHotel, ['101', '102', '103', '104', '105'].map((n) => ({ floor: '1. OG', number: n })));
  await hk.setOccupancy(actor, { hotel_id: boardHotel, day: TODAY, rooms: [
    { room: '101', occupancy: 'DEPARTURE' }, { room: '102', occupancy: 'DEPARTURE_ARRIVAL' },
    { room: '103', occupancy: 'STAYOVER' }, { room: '104', occupancy: 'ARRIVAL' }, { room: '105', occupancy: 'VACANT' },
  ] });
});

afterAll(async () => {
  await p.dailyShiftSummary.deleteMany({ where: { hotel_id: { in: [boardHotel, manualHotel] } } });
  await p.workerAssignment.deleteMany({ where: { hotel_id: { in: [boardHotel, manualHotel] } } });
  await p.hotel.deleteMany({ where: { id: { in: [boardHotel, manualHotel] } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('daily shift summary from the room board (real database)', () => {
  it('counts rooms from the board and people from the shifts, with nothing typed', async () => {
    const [s] = await svc.getSummariesByDateRange(boardHotel, day, day);
    expect(s).toMatchObject({
      id: null, rooms_source: 'room_board',
      checkout_rooms: 2, // departure + departure/arrival
      stay_over_rooms: 1,
      total_rooms: 3, // the rooms to clean
      total_people_working: 2, // the cancelled shift does not count
    });
  });

  it('keeps notes, but typed room counts never override a board day', async () => {
    const s = await svc.upsertSummary(boardHotel, day, { total_rooms: 90, stay_over_rooms: 10, checkout_rooms: 80, total_people_working: 9, notes: 'Lift out' }, mgrId);
    expect(s).toMatchObject({ total_rooms: 3, total_people_working: 2, notes: 'Lift out', rooms_source: 'room_board' });
    // The typed numbers are still stored, so they return if the board is not used.
    expect(await p.dailyShiftSummary.findFirst({ where: { hotel_id: boardHotel } })).toMatchObject({ total_rooms: 90 });
  });

  it('a hotel not on the board keeps its typed rooms, with people read from the shifts', async () => {
    await svc.upsertSummary(manualHotel, day, { total_rooms: 40, stay_over_rooms: 15, checkout_rooms: 25, total_people_working: 7, notes: null }, mgrId);
    const [s] = await svc.getSummariesByDateRange(manualHotel, day, day);
    expect(s).toMatchObject({ rooms_source: 'manual', total_rooms: 40, checkout_rooms: 25, total_people_working: 1 });
  });
});

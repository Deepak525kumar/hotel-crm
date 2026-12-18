import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import { RoomCleaningStatus, RoomOccupancy } from '@prisma/client';

/**
 * Demo hotel occupancy (found 2026-12-18 testing the App Store reviewer flow on
 * production): worker@demo.com could check in and see eight rooms, but Start
 * answered "Room 101 does not need cleaning right now" on all of them, because
 * nobody sets the demo hotel's occupancy and each day starts unset.
 *
 * DemoOccupancyJob gives every unset room of the ONE configured hotel a
 * DEPARTURE through the manager's own setOccupancy path. These pin what it
 * does and, more importantly, what it must not do: overwrite what a person set,
 * touch another hotel, or write as anyone but that hotel's real manager.
 *
 * Real Postgres, fictional tagged data, deleted afterwards.
 */
import { loadEnv } from '../config/env.js';
import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { DemoOccupancyJob, berlinDay } from '../modules/housekeeping/demo-occupancy-job.js';

jest.setTimeout(60_000);

const p = getPrisma();
const hk = new HousekeepingService();
const tag = `dmo${Date.now()}`;
const today = berlinDay();
const dayKey = new Date(`${today}T00:00:00.000Z`);
let managerId = '';
let demoHotel = '';
let otherHotel = '';
let unmanagedHotel = '';

async function hotelWithRooms(name: string, manager: string | null, numbers: string[]) {
  const h = await p.hotel.create({
    data: { name: `${tag} ${name}`, city: 'Berlin', address: 'Teststr. 1', manager_user_id: manager },
  });
  const f = await p.hotelFloor.create({ data: { hotel_id: h.id, name: '1. OG' } });
  for (const n of numbers) {
    await p.hotelRoom.create({ data: { hotel_id: h.id, floor_id: f.id, number: n, room_key: n } });
  }
  return h.id;
}

const job = (hotelId: string) => new DemoOccupancyJob(p, hk, { hotelId, intervalMs: 60_000 });
const days = (hotelId: string) =>
  p.roomDay.findMany({ where: { hotel_id: hotelId, day: dayKey }, include: { room: { select: { number: true } } } });

beforeAll(async () => {
  // The job logs through the app logger, which reads the env.
  loadEnv();
  managerId = (await p.user.create({
    data: { email: `${tag}-mgr@example.invalid`, password_hash: 'x', first_name: 'Mira', last_name: 'Testperson', role: 'MANAGER' as never },
  })).id;
  demoHotel = await hotelWithRooms('Demo', managerId, ['101', '102', '103']);
  otherHotel = await hotelWithRooms('Other', managerId, ['201']);
  unmanagedHotel = await hotelWithRooms('Unmanaged', null, ['301']);
});

afterAll(async () => {
  await p.hotel.deleteMany({ where: { name: { startsWith: tag } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('DemoOccupancyJob', () => {
  it("leaves a room the manager already set today alone, and makes the unset ones cleanable", async () => {
    const actor = { userId: managerId, role: 'manager', scope: { type: 'hotel' as const, hotel_id: demoHotel } };
    await hk.setOccupancy(actor, { hotel_id: demoHotel, day: today, rooms: [{ room: '103', occupancy: RoomOccupancy.STAYOVER }] });

    const { set } = await job(demoHotel).runOnce();
    expect(set).toBe(2);

    const rows = await days(demoHotel);
    const by = Object.fromEntries(rows.map((r) => [r.room.number, r]));
    expect(by['101']).toMatchObject({ occupancy: RoomOccupancy.DEPARTURE, cleaning_status: RoomCleaningStatus.UNCLEAN });
    expect(by['102']).toMatchObject({ occupancy: RoomOccupancy.DEPARTURE, cleaning_status: RoomCleaningStatus.UNCLEAN });
    // Set by a person before the job ran: untouched.
    expect(by['103']).toMatchObject({ occupancy: RoomOccupancy.STAYOVER });
    // Attributed to the hotel's real manager, as the manager's own save would be.
    expect(by['101']!.occupancy_set_by_id).toBe(managerId);
  });

  it('a second run the same day changes nothing', async () => {
    const before = await days(demoHotel);
    const { set } = await job(demoHotel).runOnce();
    expect(set).toBe(0);
    const after = await days(demoHotel);
    expect(after.map((r) => [r.room.number, r.occupancy, r.occupancy_set_at?.toISOString()]).sort()).toEqual(
      before.map((r) => [r.room.number, r.occupancy, r.occupancy_set_at?.toISOString()]).sort()
    );
  });

  it('touches only the configured hotel', async () => {
    expect(await days(otherHotel)).toHaveLength(0);
  });

  it('a hotel with no manager is skipped, not written as someone else', async () => {
    const { set } = await job(unmanagedHotel).runOnce();
    expect(set).toBe(0);
    expect(await days(unmanagedHotel)).toHaveLength(0);
  });

  it('a deactivated hotel is skipped', async () => {
    await p.hotel.update({ where: { id: otherHotel }, data: { is_active: false } });
    const { set } = await job(otherHotel).runOnce();
    expect(set).toBe(0);
    expect(await days(otherHotel)).toHaveLength(0);
  });
});

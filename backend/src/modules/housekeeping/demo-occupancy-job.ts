import type { PrismaClient } from '@prisma/client';
import { RoomOccupancy, RoomStatusSource, UserRole } from '@prisma/client';

import type { ScheduledJob } from '../../lib/scheduler.js';
import { logger } from '../../lib/logger.js';
import type { HousekeepingService } from './service.js';

/**
 * Keeps the App Store demo hotel cleanable every day.
 *
 * Found 2026-12-18 testing the reviewer flow on production: worker@demo.com
 * could check in and see eight rooms, but Start answered "Room 101 does not
 * need cleaning right now" on every one. No manager sets occupancy for the
 * demo hotel, so each new day starts with every room unset, and an App
 * Reviewer who signs in as the worker finds nothing they can do.
 *
 * What it does, once per interval: every active room of ONE configured hotel
 * that has no occupancy for today (Berlin) is set to DEPARTURE, which marks it
 * UNCLEAN. Nothing else.
 *
 *  - It goes through HousekeepingService.setOccupancy, the path the manager's
 *    Room board uses, acting AS that hotel's manager with the scope the manager
 *    gets at login. No direct RoomDay write, so every rule of that path holds
 *    (a room already cleaned today is not made unclean again; a status set by
 *    hand is never overwritten).
 *  - Only rooms with no occupancy are sent, so anything a person set today is
 *    left alone, and a second run the same day sends nothing.
 *  - It is off unless DEMO_OCCUPANCY_HOTEL_ID is set, and it touches that hotel
 *    only. A real hotel must never get invented occupancy.
 *  - A hotel with no live manager is skipped and logged rather than written as
 *    some other user: the write is attributed to a real manager or not made.
 *
 * Rollback: unset DEMO_OCCUPANCY_HOTEL_ID with env-edit.sh and reload the
 * worker; the job is then not registered. Occupancy it already set stays,
 * exactly as if the manager had set it.
 */
export class DemoOccupancyJob implements ScheduledJob {
  readonly name = 'demo-occupancy';
  readonly intervalMs: number;
  private readonly hotelId: string;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly housekeeping: Pick<HousekeepingService, 'setOccupancy'>,
    opts: { hotelId: string; intervalMs: number }
  ) {
    this.hotelId = opts.hotelId;
    this.intervalMs = opts.intervalMs;
  }

  async run(): Promise<void> {
    await this.runOnce();
  }

  /** One pass; returns how many rooms it gave an occupancy (for tests and logs). */
  async runOnce(): Promise<{ set: number }> {
    const hotel = await this.prisma.hotel.findFirst({
      where: { id: this.hotelId, is_active: true, deleted_at: null },
      select: { id: true, manager_user_id: true },
    });
    if (!hotel) {
      logger.warn('demo-occupancy: hotel not found or not active; skipped', { hotel_id: this.hotelId });
      return { set: 0 };
    }
    const manager = hotel.manager_user_id
      ? await this.prisma.user.findFirst({
          where: { id: hotel.manager_user_id, role: UserRole.MANAGER, is_active: true, deleted_at: null },
          select: { id: true },
        })
      : null;
    if (!manager) {
      logger.warn('demo-occupancy: hotel has no live manager; skipped', { hotel_id: hotel.id });
      return { set: 0 };
    }

    const today = berlinDay();
    const rooms = await this.prisma.hotelRoom.findMany({
      where: {
        hotel_id: hotel.id,
        active: true,
        // No row for today, or a row whose occupancy nobody set (the column
        // defaults to VACANT, so set-ness is occupancy_set_at, not the value).
        NOT: { days: { some: { day: new Date(`${today}T00:00:00.000Z`), occupancy_set_at: { not: null } } } },
      },
      select: { number: true },
    });
    if (rooms.length === 0) return { set: 0 };

    await this.housekeeping.setOccupancy(
      { userId: manager.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotel.id } },
      { hotel_id: hotel.id, day: today, rooms: rooms.map((r) => ({ room: r.number, occupancy: RoomOccupancy.DEPARTURE })) },
      RoomStatusSource.SYSTEM
    );
    logger.info('demo-occupancy: set', { hotel_id: hotel.id, day: today, rooms: rooms.length });
    return { set: rooms.length };
  }
}

/** Today's date in Europe/Berlin as YYYY-MM-DD; a UTC day is wrong after 23:00. */
export function berlinDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(now);
}

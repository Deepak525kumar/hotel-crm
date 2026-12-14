import type { PrismaClient } from '@prisma/client';

/**
 * Earned worked time (owner, 2026-12-15).
 *
 * "Worked time" on a shift is the time equivalent of the rooms the cleaner
 * finished, at the ideal minutes the manager set -- not the hours between
 * check-in and check-out. 4 rooms at 30 min is 2h 00m earned on an 8-hour
 * shift. Clock time stays on the attendance record beside it.
 *
 * Owner decisions:
 *  - a room earns when the cleaner presses Finish (not when a checker passes
 *    it), and only once: a rework re-clean earns nothing extra;
 *  - the minutes are the room's ideal time AS IT WAS AT FINISH
 *    (RoomDay.ideal_minutes_snapshot), so a later edit never changes a past
 *    shift;
 *  - +30 min break, once, when the earned time is strictly over 4 h.
 *
 * Typed rooms from older app binaries (a RoomLog with no board row behind
 * it) earn the hotel default, once each.
 */

export const BREAK_AFTER_MINUTES = 240;
export const BREAK_MINUTES = 30;

/** Rooms' minutes -> minutes with the break. 240 stays 240; 241 becomes 271. */
export function applyBreak(roomMinutes: number): { total: number; break_minutes: number } {
  const breakMinutes = roomMinutes > BREAK_AFTER_MINUTES ? BREAK_MINUTES : 0;
  return { total: roomMinutes + breakMinutes, break_minutes: breakMinutes };
}

export interface EarnedTime {
  /** Rooms' ideal minutes plus the break. */
  earned_minutes: number;
  /** The rooms' share alone. */
  room_minutes: number;
  break_minutes: number;
  rooms_finished: number;
}

const ZERO: EarnedTime = { earned_minutes: 0, room_minutes: 0, break_minutes: 0, rooms_finished: 0 };

const keyOf = (workerId: string, hotelId: string, day: Date) => `${workerId}|${hotelId}|${day.toISOString().slice(0, 10)}`;

/**
 * Earned time for many (worker, hotel, day) shifts in two queries, so a list
 * of attendance records is not N+1. Missing keys come back as zero.
 */
export async function earnedFor(
  prisma: Pick<PrismaClient, 'roomDay' | 'roomLog' | 'hotel'>,
  shifts: Array<{ worker_id: string; hotel_id: string; day: Date }>
): Promise<Map<string, EarnedTime>> {
  const out = new Map<string, EarnedTime>();
  if (shifts.length === 0) return out;
  const workers = [...new Set(shifts.map((s) => s.worker_id))];
  const hotels = [...new Set(shifts.map((s) => s.hotel_id))];
  const days = [...new Set(shifts.map((s) => s.day.toISOString().slice(0, 10)))].map((d) => new Date(`${d}T00:00:00.000Z`));
  const wanted = new Set(shifts.map((s) => keyOf(s.worker_id, s.hotel_id, s.day)));

  const [boardRows, typedLogs, hotelRows] = await Promise.all([
    prisma.roomDay.findMany({
      where: { cleaned_by_id: { in: workers }, hotel_id: { in: hotels }, day: { in: days }, ideal_minutes_snapshot: { not: null } },
      select: { cleaned_by_id: true, hotel_id: true, day: true, ideal_minutes_snapshot: true },
    }),
    // Typed in the old flow: a RoomLog no board row links to.
    prisma.roomLog.findMany({
      where: { worker_id: { in: workers }, hotel_id: { in: hotels }, day: { in: days }, room_day: null },
      select: { worker_id: true, hotel_id: true, day: true },
    }),
    prisma.hotel.findMany({ where: { id: { in: hotels } }, select: { id: true, default_room_minutes: true } }),
  ]);
  const defaultOf = new Map(hotelRows.map((h) => [h.id, h.default_room_minutes]));

  const sums = new Map<string, { minutes: number; rooms: number }>();
  const add = (k: string, minutes: number) => {
    if (!wanted.has(k)) return;
    const s = sums.get(k) ?? { minutes: 0, rooms: 0 };
    s.minutes += minutes;
    s.rooms += 1;
    sums.set(k, s);
  };
  for (const r of boardRows) add(keyOf(r.cleaned_by_id!, r.hotel_id, r.day), r.ideal_minutes_snapshot!);
  for (const l of typedLogs) add(keyOf(l.worker_id, l.hotel_id, l.day), defaultOf.get(l.hotel_id) ?? 30);

  for (const k of wanted) {
    const s = sums.get(k);
    if (!s) {
      out.set(k, ZERO);
      continue;
    }
    const b = applyBreak(s.minutes);
    out.set(k, { earned_minutes: b.total, room_minutes: s.minutes, break_minutes: b.break_minutes, rooms_finished: s.rooms });
  }
  return out;
}

export async function earnedMinutes(
  prisma: Pick<PrismaClient, 'roomDay' | 'roomLog' | 'hotel'>,
  shift: { worker_id: string; hotel_id: string; day: Date }
): Promise<EarnedTime> {
  return (await earnedFor(prisma, [shift])).get(keyOf(shift.worker_id, shift.hotel_id, shift.day)) ?? ZERO;
}

export function earnedKey(shift: { worker_id: string; hotel_id: string; day: Date }): string {
  return keyOf(shift.worker_id, shift.hotel_id, shift.day);
}

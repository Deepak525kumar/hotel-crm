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
 *  - the minutes are the room's ideal time AS IT WAS AT FINISH, frozen on
 *    the cleaner's RoomLog (RoomLog.ideal_minutes), so a later edit or a
 *    manager re-clean never changes a past shift;
 *  - +30 min break, once, when the earned time is strictly over 4 h.
 *
 * Typed rooms from older app binaries (a RoomLog with no board row behind
 * it) earn the hotel default, once each.
 */

export const BREAK_AFTER_MINUTES = 240;
export const BREAK_MINUTES = 30;

/**
 * Too fast to be a real clean (owner decisions D10 and D23, 2026-12-20):
 * finished in under a quarter of the room's ideal minutes. FLAGGED, never
 * refused and never docked -- the credit stays the ideal snapshot, as decided
 * on 2026-12-15 above; the flag only puts the room in front of a manager.
 * HK-2: a room started and finished 2 s apart was credited 35 minutes with
 * nothing anywhere saying so.
 */
export const TOO_FAST_SHARE = 0.25;

export function isTooFast(actualMinutes: number | null | undefined, idealMinutes: number | null | undefined): boolean {
  if (actualMinutes == null || !idealMinutes || idealMinutes <= 0) return false;
  return actualMinutes < idealMinutes * TOO_FAST_SHARE;
}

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
  prisma: Pick<PrismaClient, 'roomLog' | 'hotel'>,
  shifts: Array<{ worker_id: string; hotel_id: string; day: Date }>
): Promise<Map<string, EarnedTime>> {
  const out = new Map<string, EarnedTime>();
  if (shifts.length === 0) return out;
  const workers = [...new Set(shifts.map((s) => s.worker_id))];
  const hotels = [...new Set(shifts.map((s) => s.hotel_id))];
  const days = [...new Set(shifts.map((s) => s.day.toISOString().slice(0, 10)))].map((d) => new Date(`${d}T00:00:00.000Z`));
  const wanted = new Set(shifts.map((s) => keyOf(s.worker_id, s.hotel_id, s.day)));

  // One row per finished room per cleaner: the RoomLog each Finish writes
  // (or a typed log from an older binary). Counting from the log, not from
  // RoomDay.cleaned_by_id, is what keeps a manager re-clean from taking
  // minutes off a shift that is already over (review 2026-12-15).
  const [logs, hotelRows] = await Promise.all([
    prisma.roomLog.findMany({
      where: { worker_id: { in: workers }, hotel_id: { in: hotels }, day: { in: days } },
      select: { worker_id: true, hotel_id: true, day: true, ideal_minutes: true },
    }),
    prisma.hotel.findMany({ where: { id: { in: hotels } }, select: { id: true, default_room_minutes: true } }),
  ]);
  const defaultOf = new Map(hotelRows.map((h) => [h.id, h.default_room_minutes]));

  const sums = new Map<string, { minutes: number; rooms: number }>();
  for (const l of logs) {
    const k = keyOf(l.worker_id, l.hotel_id, l.day);
    if (!wanted.has(k)) continue;
    const s = sums.get(k) ?? { minutes: 0, rooms: 0 };
    // Null on typed and pre-2026-12-15 logs: the hotel default, as decided.
    s.minutes += l.ideal_minutes ?? defaultOf.get(l.hotel_id) ?? 30;
    s.rooms += 1;
    sums.set(k, s);
  }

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
  prisma: Pick<PrismaClient, 'roomLog' | 'hotel'>,
  shift: { worker_id: string; hotel_id: string; day: Date }
): Promise<EarnedTime> {
  return (await earnedFor(prisma, [shift])).get(keyOf(shift.worker_id, shift.hotel_id, shift.day)) ?? ZERO;
}

export function earnedKey(shift: { worker_id: string; hotel_id: string; day: Date }): string {
  return keyOf(shift.worker_id, shift.hotel_id, shift.day);
}

import type { AttendanceStatus } from '@/types/api';

/**
 * What the Attendance tab shows (owner, 2026-12-14: "cards that are empty
 * with say expected"). Twin of the same file in the other on-site app.
 */
type Row = {
  status: AttendanceStatus;
  check_in_at?: string | null;
  check_out_at?: string | null;
  expected_start?: string | null;
  minutes_worked?: number | null;
  minutes_late?: number | null;
};

/**
 * An EXPECTED record with no check-in is the placeholder written when the
 * shift was planned. It holds no attendance -- the card was a date of "—", a
 * time of "— – —" and the word Expected. Upcoming shifts live on Home and
 * Schedule; this tab is the record of what happened.
 */
export function isPlaceholder(a: Row): boolean {
  return a.status === 'EXPECTED' && !a.check_in_at;
}

/** Minutes worked: the server's figure, else check-out minus check-in. */
export function minutesOf(a: Row): number | null {
  if (typeof a.minutes_worked === 'number' && a.minutes_worked > 0) return a.minutes_worked;
  if (!a.check_in_at || !a.check_out_at) return null;
  const ms = new Date(a.check_out_at).getTime() - new Date(a.check_in_at).getTime();
  return ms > 0 ? Math.round(ms / 60_000) : null;
}

/** The instant a record is "on": when they checked in, else when it was planned. */
export function recordInstant(a: Row): string | null {
  return a.check_in_at ?? a.expected_start ?? null;
}

/** Shifts attended, minutes worked and late arrivals over the last `days` days. */
export function summarize(rows: readonly Row[], now: Date, days = 30): { shifts: number; minutes: number; late: number } {
  const since = now.getTime() - days * 86_400_000;
  let shifts = 0;
  let minutes = 0;
  let late = 0;
  for (const a of rows) {
    if (!a.check_in_at || new Date(a.check_in_at).getTime() < since) continue;
    shifts += 1;
    minutes += minutesOf(a) ?? 0;
    if (a.status === 'LATE' || (a.minutes_late ?? 0) > 0) late += 1;
  }
  return { shifts, minutes, late };
}

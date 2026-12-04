import type { Attendance, CalendarEntryDto, WorkRequest } from "@/lib/types";

/**
 * Pure arithmetic behind the staffing dashboard, kept out of the components so
 * the numbers a manager acts on mid-shift can be tested without rendering.
 */

export interface TodayHotelRow {
  hotelId: string;
  hotelName: string | null;
  /** Null when calendar placements could not be read (see ManagerToday). */
  scheduled: number | null;
  checkedIn: number;
  absent: number;
  /** Null whenever `scheduled` is -- it cannot be derived without it. */
  notYetIn: number | null;
}

const CHECKED_IN = new Set<Attendance["status"]>(["PRESENT", "LATE"]);

export function buildTodayRows(
  entries: CalendarEntryDto[] | null,
  attendance: Attendance[],
  hotelNames: ReadonlyMap<string, string> = new Map(),
): TodayHotelRow[] {
  const rows = new Map<string, TodayHotelRow>();
  const row = (hotelId: string, name?: string | null) => {
    let r = rows.get(hotelId);
    if (!r) {
      r = {
        hotelId,
        hotelName: name ?? hotelNames.get(hotelId) ?? null,
        scheduled: entries ? 0 : null,
        checkedIn: 0,
        absent: 0,
        notYetIn: null,
      };
      rows.set(hotelId, r);
    } else if (!r.hotelName && name) {
      r.hotelName = name;
    }
    return r;
  };

  // A NO_SHOW placement counts as absent even when nobody has written an ABSENT
  // attendance row for it yet -- the same "reads as covered on the day it most
  // needs attention" trap UNSTAFFED_STATUSES in lib/types.ts documents. Keyed
  // by assignment so a no-show that ALSO has an ABSENT row is counted once.
  const absentAssignments = new Map<string, string>();
  for (const e of entries ?? []) {
    // A cancelled placement is not a person the hotel is waiting for.
    if (e.assignment_status === "CANCELLED") continue;
    const r = row(e.hotel_id, e.hotel?.name);
    r.scheduled = (r.scheduled ?? 0) + 1;
    if (e.assignment_status === "NO_SHOW") absentAssignments.set(e.assignment_id, e.hotel_id);
  }
  for (const a of attendance) {
    const r = row(a.hotel_id);
    if (CHECKED_IN.has(a.status)) r.checkedIn += 1;
    else if (a.status === "ABSENT") absentAssignments.set(a.assignment_id, a.hotel_id);
  }
  for (const hotelId of absentAssignments.values()) row(hotelId).absent += 1;

  for (const r of rows.values()) {
    // Floored: an attendance row for a placement made after the fact, or a
    // walk-in, would otherwise show a negative "not yet in".
    r.notYetIn = r.scheduled === null ? null : Math.max(0, r.scheduled - r.checkedIn - r.absent);
  }
  return [...rows.values()].sort((a, b) =>
    (a.hotelName ?? a.hotelId).localeCompare(b.hotelName ?? b.hotelId),
  );
}

export function totalTodayRows(
  rows: TodayHotelRow[],
  scheduleKnown: boolean,
): Omit<TodayHotelRow, "hotelId" | "hotelName"> {
  const add = (pick: (r: TodayHotelRow) => number | null) =>
    rows.reduce((n, r) => n + (pick(r) ?? 0), 0);
  return {
    scheduled: scheduleKnown ? add((r) => r.scheduled) : null,
    checkedIn: add((r) => r.checkedIn),
    absent: add((r) => r.absent),
    notYetIn: scheduleKnown ? add((r) => r.notYetIn) : null,
  };
}

/**
 * Attendance a manager can act on today. EXPECTED is excluded: it is the
 * pre-shift placeholder, and asking someone to verify a check-in that has not
 * happened is a zero dressed up as work.
 */
export function countUnverified(attendance: Attendance[]): number {
  return attendance.filter((a) => !a.is_verified && a.status !== "EXPECTED").length;
}

export const OPEN_JOB_STATUSES: WorkRequest["status"][] = ["OPEN", "PARTIALLY_FILLED"];

/**
 * Unfilled job requests from today on, soonest first. The server orders the
 * list by shift_date DESCENDING (job-requests/service.ts list()), the reverse
 * of what someone staffing tomorrow needs, so it is re-sorted here. Past-dated
 * rows still marked open are dropped: nobody can fill a shift that is over.
 */
export function upcomingOpenJobRequests(requests: WorkRequest[], today: string): WorkRequest[] {
  return requests
    .filter((r) => OPEN_JOB_STATUSES.includes(r.status) && r.shift_date >= today)
    .sort(
      (a, b) =>
        a.shift_date.localeCompare(b.shift_date) ||
        a.shift_start_time.localeCompare(b.shift_start_time),
    );
}

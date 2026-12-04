import { CALENDAR_TIMEZONE, toDateKey } from "@/lib/calendar";
import type { Assignment, Attendance, AuthUser, Role, UserSummary, WorkRequest } from "@/lib/types";

/**
 * Pure logic behind the staffing dashboard, kept out of the components so
 * what a manager acts on mid-shift can be tested without rendering.
 */

/* --------------------------------------------------------------- dates -- */

/**
 * `key` plus `days`, as YYYY-MM-DD. Built from local y/m/d components, the
 * same convention as toDateKey(): adding 24h of milliseconds instead skips or
 * repeats a day across a DST change.
 */
export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return toDateKey(new Date(y!, m! - 1, d! + days));
}

/** The wall-clock time in Frankfurt as HH:mm, comparable with a shift's start. */
export function nowHHmmInCalendarTimezone(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: CALENDAR_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);
}

/* --------------------------------------------------------- permissions -- */

const STAFF_ROLES: readonly Role[] = ["admin", "manager", "regional_manager"];

/**
 * Whether the signed-in user may perform a dashboard action. Mirrors the
 * route: every action here sits behind requireRole(admin, manager,
 * regional_manager) or the service's equivalent, and most also behind
 * requirePermission(token). The token is checked against `user.permissions`,
 * which the server derives from ROLE_PERMISSIONS at login -- never a list
 * restated here.
 */
export function canAct(
  user: Pick<AuthUser, "role" | "permissions"> | null | undefined,
  token?: string,
): boolean {
  if (!user || !STAFF_ROLES.includes(user.role)) return false;
  return token === undefined || (user.permissions ?? []).includes(token);
}

/* ------------------------------------------------------------ the day -- */

export type PersonState = "in" | "notYetIn" | "absent";

export interface DayPerson {
  assignmentId: string;
  workerId: string;
  name: string | null;
  phone: string | null;
  shiftStart: string | null;
  shiftEnd: string | null;
  state: PersonState;
  /** Assignment NO_SHOW (set by the server's sweep), as opposed to a manager-marked ABSENT. */
  noShow: boolean;
  checkInAt: string | null;
  late: boolean;
  attendanceId: string | null;
  verified: boolean;
  /** Not in, and the shift has started. Only knowable when the shift has a time. */
  overdue: boolean;
}

export interface HotelDay {
  hotelId: string;
  hotelName: string | null;
  people: DayPerson[];
  counts: { scheduled: number; checkedIn: number; absent: number; notYetIn: number };
}

// REASSIGNED: the shift moved to someone else, whose own assignment is in the
// list. CANCELLED: nobody is expected. Counting either would show a person the
// hotel is not waiting for.
const NOT_SCHEDULED = new Set<Assignment["status"]>(["CANCELLED", "REASSIGNED"]);
const IN_ATTENDANCE = new Set<Attendance["status"]>(["PRESENT", "LATE", "PARTIAL"]);
const ABSENT_ATTENDANCE = new Set<Attendance["status"]>(["ABSENT", "EXCUSED"]);

function fullName(u: { first_name: string; last_name: string } | undefined): string | null {
  return u ? `${u.first_name} ${u.last_name}`.trim() || null : null;
}

/**
 * Per hotel, who is scheduled and where each person stands.
 *
 * `now` is the Frankfurt HH:mm used to flag an overdue arrival; pass null for
 * a day that has not started (tomorrow), where nobody can be late yet.
 */
export function buildHotelDays(
  assignments: Assignment[],
  attendance: Attendance[],
  directory: ReadonlyMap<string, UserSummary> = new Map(),
  now: string | null = null,
): HotelDay[] {
  const byAssignment = new Map(attendance.map((a) => [a.assignment_id, a]));
  const hotels = new Map<string, HotelDay>();

  for (const a of assignments) {
    if (NOT_SCHEDULED.has(a.status)) continue;
    let hotel = hotels.get(a.hotel_id);
    if (!hotel) {
      hotel = {
        hotelId: a.hotel_id,
        hotelName: a.hotel?.name ?? null,
        people: [],
        counts: { scheduled: 0, checkedIn: 0, absent: 0, notYetIn: 0 },
      };
      hotels.set(a.hotel_id, hotel);
    }
    const att = byAssignment.get(a.id);
    const user = directory.get(a.worker_id);
    const noShow = a.status === "NO_SHOW";
    // An assignment IN_PROGRESS or COMPLETED has been started by the worker
    // even when its attendance row fell outside the attendance query's UTC
    // window (attendance/service.ts filters expected_start on UTC bounds, so a
    // shift starting just after Berlin midnight lands on the previous day).
    const state: PersonState =
      noShow || (att && ABSENT_ATTENDANCE.has(att.status))
        ? "absent"
        : (att && IN_ATTENDANCE.has(att.status)) || a.status === "IN_PROGRESS" || a.status === "COMPLETED"
          ? "in"
          : "notYetIn";
    const shiftStart = a.shift_start_time ?? null;

    hotel.people.push({
      assignmentId: a.id,
      workerId: a.worker_id,
      name: a.worker_name ?? fullName(user),
      phone: user?.phone ?? null,
      shiftStart,
      shiftEnd: a.shift_end_time ?? null,
      state,
      noShow,
      checkInAt: att?.check_in_at ?? null,
      late: att?.status === "LATE",
      attendanceId: att?.id ?? null,
      verified: att?.is_verified ?? false,
      overdue: state === "notYetIn" && now !== null && shiftStart !== null && now >= shiftStart,
    });
    hotel.counts.scheduled += 1;
    if (state === "in") hotel.counts.checkedIn += 1;
    else if (state === "absent") hotel.counts.absent += 1;
    else hotel.counts.notYetIn += 1;
  }

  for (const h of hotels.values()) {
    h.people.sort(
      (x, y) =>
        (x.shiftStart ?? "99:99").localeCompare(y.shiftStart ?? "99:99") ||
        (x.name ?? "").localeCompare(y.name ?? ""),
    );
  }
  return [...hotels.values()].sort((a, b) =>
    (a.hotelName ?? a.hotelId).localeCompare(b.hotelName ?? b.hotelId),
  );
}

/** Worker names for the day's absences, unresolvable ids last as "—". */
export function absenceNames(
  absences: { worker_id: string }[],
  directory: ReadonlyMap<string, UserSummary>,
): string[] {
  const named = absences.map((a) => fullName(directory.get(a.worker_id)));
  return [
    ...named.filter((n): n is string => n !== null).sort((a, b) => a.localeCompare(b)),
    ...named.filter((n) => n === null).map(() => "—"),
  ];
}

/**
 * Attendance a manager can act on today. EXPECTED is excluded: it is the
 * pre-shift placeholder, and asking someone to verify a check-in that has not
 * happened is a zero dressed up as work.
 */
export function countUnverified(attendance: Attendance[]): number {
  return attendance.filter((a) => !a.is_verified && a.status !== "EXPECTED").length;
}

/* ------------------------------------------------------- job requests -- */

export const OPEN_JOB_STATUSES: WorkRequest["status"][] = ["OPEN", "PARTIALLY_FILLED"];

/**
 * Unfilled job requests from `from` to `to` inclusive (open-ended when `to`
 * is omitted), soonest first. The server orders the list by shift_date
 * DESCENDING (job-requests/service.ts list()), the reverse of what someone
 * staffing tomorrow needs. Past-dated rows still marked open are dropped:
 * nobody can fill a shift that is over.
 */
export function upcomingOpenJobRequests(
  requests: WorkRequest[],
  from: string,
  to?: string,
): WorkRequest[] {
  return requests
    .filter(
      (r) =>
        OPEN_JOB_STATUSES.includes(r.status) &&
        r.shift_date >= from &&
        (to === undefined || r.shift_date <= to),
    )
    .sort(
      (a, b) =>
        a.shift_date.localeCompare(b.shift_date) ||
        a.shift_start_time.localeCompare(b.shift_start_time),
    );
}

/** An already-sorted list grouped by day, days in order, empty days omitted. */
export function groupByShiftDate(requests: WorkRequest[]): { day: string; requests: WorkRequest[] }[] {
  const groups: { day: string; requests: WorkRequest[] }[] = [];
  for (const r of requests) {
    const last = groups[groups.length - 1];
    if (last && last.day === r.shift_date) last.requests.push(r);
    else groups.push({ day: r.shift_date, requests: [r] });
  }
  return groups;
}

/* ------------------------------------------------------ fill the gaps -- */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

export interface RaisePrefill {
  hotel_id?: string;
  shift_date?: string;
  shift_start_time?: string;
  shift_end_time?: string;
  headcount?: string;
}

function toSearch(params: Record<string, string | null | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Link to the existing raise-a-job-request page, prefilled. */
export function raiseJobHref(p: RaisePrefill): string {
  return `/requests/broadcasts/new${toSearch({ ...p })}`;
}

/** Link to the existing place-on-calendar page, prefilled. */
export function placeWorkerHref(p: { hotel_id: string; day: string }): string {
  return `/assignments/calendar-entries/new${toSearch(p)}`;
}

/**
 * Reads the prefill back on the form pages. Anything malformed is dropped
 * rather than shown: a hand-edited URL should leave a field empty, not put
 * text the form's own validation never expected into it.
 */
export function readRaisePrefill(sp: { get(name: string): string | null }): RaisePrefill {
  const pick = (k: string, re: RegExp) => {
    const v = sp.get(k);
    return v && re.test(v) ? v : undefined;
  };
  const headcount = sp.get("headcount");
  return {
    hotel_id: sp.get("hotel_id") || undefined,
    shift_date: pick("shift_date", DATE_RE),
    shift_start_time: pick("shift_start_time", TIME_RE),
    shift_end_time: pick("shift_end_time", TIME_RE),
    headcount: headcount && /^[1-9]\d{0,2}$/.test(headcount) ? headcount : undefined,
  };
}

export function readPlacePrefill(sp: { get(name: string): string | null }): { hotel_id?: string; day?: string } {
  const day = sp.get("day");
  return {
    hotel_id: sp.get("hotel_id") || undefined,
    day: day && DATE_RE.test(day) ? day : undefined,
  };
}

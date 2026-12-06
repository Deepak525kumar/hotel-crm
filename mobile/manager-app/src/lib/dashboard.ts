import type {
  Attendance,
  AttendanceStatus,
  AssignmentStatus,
  User,
  WorkRequest,
  WorkRequestStatus,
  WorkerAssignment,
} from '@hotel-crm/mobile-shared';

import { addDays } from '@/lib/agenda';

/**
 * Pure logic behind the Home bands.
 *
 * PORTED, NOT SHARED, from `frontend/lib/dashboard.ts` (PR #705). There is no
 * frontend<->mobile code-sharing mechanism in this repo -- the locale
 * catalogues are copies pinned by a deep-equal test, and `mobile/shared`
 * is consumed by this app alone -- and Metro resolving a file outside the
 * workspace is the kind of thing that works locally and fails in an EAS
 * build. So this is a port, and the two must be KEPT IN STEP by hand: a
 * change to the day-row states, the thin-day rule or the prefill validation
 * on one side belongs on the other. Differences are deliberate and listed:
 *
 * - Days are YYYY-MM-DD strings throughout and use `addDays` (Date.UTC),
 *   this app's convention (lib/agenda.ts), rather than the web's local-Date
 *   toDateKey. Both are DST-safe; mixing them in one file would not be.
 * - Prefills read expo-router params (string | string[] | undefined) rather
 *   than URLSearchParams.
 * - "Place a worker" opens the calendar's own placement sheet, because this
 *   app has no standalone placement screen.
 */

export const CALENDAR_TIMEZONE = 'Europe/Berlin';

/* ---------------------------------------------------------------- dates -- */

/** The wall-clock time in Berlin as HH:mm, comparable with a shift's start. */
export function nowHHmmInBerlin(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: CALENDAR_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
}

/** An ISO instant as Berlin HH:mm -- a check-in shown in the device's zone would disagree with the shift. */
export function berlinTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : nowHHmmInBerlin(d);
}

/* ---------------------------------------------------------- permissions -- */

const STAFF_ROLES: readonly string[] = ['admin', 'manager', 'regional_manager'];

/**
 * Whether the signed-in user may be OFFERED a Home action. All three staff
 * roles by exact string -- `regional_manager` is listed, because a gate
 * written for 'manager' alone locks an RM out silently. The token is checked
 * against `user.permissions`, which the server derives from ROLE_PERMISSIONS
 * on login and /auth/me, never a list restated here. A hint only: every
 * route re-derives authorization.
 */
export function canAct(
  user: Pick<User, 'role' | 'permissions'> | null | undefined,
  token?: string
): boolean {
  if (!user || !STAFF_ROLES.includes(user.role)) return false;
  return token === undefined || (user.permissions ?? []).includes(token);
}

/**
 * The token each action is offered on, mirroring its route:
 * - verify: PATCH /attendance/:id has no route gate; the service refuses
 *   self-scoped roles on others' records and re-checks hotel scope.
 * - fulfil: POST /hr/payroll/:id/fulfil, requirePermission('hr:write').
 * - raise:  POST /work-requests/broadcasts, requirePermission('staffing:write').
 * - place:  POST /assignments/calendar-entries, role gate only.
 */
export const ACTION_TOKENS = {
  verify: undefined,
  fulfil: 'hr:write',
  raise: 'staffing:write',
  place: undefined,
  directory: 'users:read',
} as const;

/* ------------------------------------------------------------- the day -- */

export type PersonState = 'in' | 'notYetIn' | 'absent';

export interface DayPerson {
  assignmentId: string;
  workerId: string;
  name: string | null;
  phone: string | null;
  shiftStart: string | null;
  shiftEnd: string | null;
  state: PersonState;
  /** Assignment NO_SHOW (the server's sweep), as opposed to a manager-marked ABSENT. */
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

type DirectoryEntry = Pick<User, 'first_name' | 'last_name'> & { phone?: string | null };

// REASSIGNED: the shift moved to someone else, whose own assignment is in the
// list. CANCELLED: nobody is expected. Counting either shows a person the
// hotel is not waiting for.
const NOT_SCHEDULED = new Set<AssignmentStatus>(['CANCELLED', 'REASSIGNED']);
const IN_ATTENDANCE = new Set<AttendanceStatus>(['PRESENT', 'LATE', 'PARTIAL']);
const ABSENT_ATTENDANCE = new Set<AttendanceStatus>(['ABSENT', 'EXCUSED']);

function fullName(u: DirectoryEntry | undefined): string | null {
  return u ? `${u.first_name} ${u.last_name}`.trim() || null : null;
}

/**
 * Per hotel, who is scheduled and where each person stands.
 *
 * `now` is the Berlin HH:mm used to flag an overdue arrival; pass null for a
 * day that has not started (tomorrow), where nobody can be late yet.
 */
export function buildHotelDays(
  assignments: WorkerAssignment[],
  attendance: Attendance[],
  directory: ReadonlyMap<string, DirectoryEntry> = new Map(),
  now: string | null = null
): HotelDay[] {
  const byAssignment = new Map(attendance.map((a) => [a.assignment_id, a]));
  const hotels = new Map<string, HotelDay>();

  for (const a of assignments) {
    if (NOT_SCHEDULED.has(a.status)) continue;
    const hotelId = a.hotel_id ?? a.hotel?.id ?? '';
    let hotel = hotels.get(hotelId);
    if (!hotel) {
      hotel = {
        hotelId,
        hotelName: a.hotel?.name ?? null,
        people: [],
        counts: { scheduled: 0, checkedIn: 0, absent: 0, notYetIn: 0 },
      };
      hotels.set(hotelId, hotel);
    }
    const att = byAssignment.get(a.id);
    const user = directory.get(a.worker_id);
    const noShow = a.status === 'NO_SHOW';
    // IN_PROGRESS/COMPLETED means the worker started even when the attendance
    // row fell outside the attendance query's UTC window: the service filters
    // expected_start on UTC bounds, so a shift just after Berlin midnight
    // lands on the previous day there.
    const state: PersonState =
      noShow || (att && ABSENT_ATTENDANCE.has(att.status))
        ? 'absent'
        : (att && IN_ATTENDANCE.has(att.status)) ||
            a.status === 'IN_PROGRESS' ||
            a.status === 'COMPLETED'
          ? 'in'
          : 'notYetIn';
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
      late: att?.status === 'LATE',
      attendanceId: att?.id ?? null,
      verified: att?.is_verified ?? false,
      overdue: state === 'notYetIn' && now !== null && shiftStart !== null && now >= shiftStart,
    });
    hotel.counts.scheduled += 1;
    if (state === 'in') hotel.counts.checkedIn += 1;
    else if (state === 'absent') hotel.counts.absent += 1;
    else hotel.counts.notYetIn += 1;
  }

  for (const h of hotels.values()) {
    h.people.sort(
      (x, y) =>
        (x.shiftStart ?? '99:99').localeCompare(y.shiftStart ?? '99:99') ||
        (x.name ?? '').localeCompare(y.name ?? '')
    );
  }
  return [...hotels.values()].sort((a, b) =>
    (a.hotelName ?? a.hotelId).localeCompare(b.hotelName ?? b.hotelId)
  );
}

/** A hotel worth opening: someone overdue or absent. The rest start closed so the eye lands on gaps. */
export function needsAttention(h: HotelDay): boolean {
  return h.people.some((p) => p.overdue || p.state === 'absent');
}

/** Worker names for the day's absences, unresolvable ids last as "—". */
export function absenceNames(
  absences: { worker_id: string; worker_name?: string | null }[],
  directory: ReadonlyMap<string, DirectoryEntry>
): string[] {
  const named = absences.map((a) => a.worker_name || fullName(directory.get(a.worker_id)));
  return [
    ...named.filter((n): n is string => !!n).sort((a, b) => a.localeCompare(b)),
    ...named.filter((n) => !n).map(() => '—'),
  ];
}

/**
 * Attendance a manager can act on today. EXPECTED is excluded: it is the
 * pre-shift placeholder, and asking someone to verify a check-in that has not
 * happened is a zero dressed up as work. (The Home this replaced counted
 * EXPECTED rows too.)
 */
export function countUnverified(attendance: Attendance[]): number {
  return attendance.filter((a) => !a.is_verified && a.status !== 'EXPECTED').length;
}

/* -------------------------------------------------------- job requests -- */

export const OPEN_JOB_STATUSES: WorkRequestStatus[] = ['OPEN', 'PARTIALLY_FILLED'];

/**
 * Unfilled job requests from `from` to `to` inclusive (open-ended when `to`
 * is omitted), soonest first. The server orders by shift_date DESCENDING,
 * the reverse of what someone staffing tomorrow needs; past-dated rows still
 * marked open are dropped because nobody can fill a shift that is over.
 */
export function upcomingOpenJobRequests(
  requests: WorkRequest[],
  from: string,
  to?: string
): WorkRequest[] {
  return requests
    .filter(
      (r) =>
        OPEN_JOB_STATUSES.includes(r.status) &&
        r.shift_date >= from &&
        (to === undefined || r.shift_date <= to)
    )
    .sort(
      (a, b) =>
        a.shift_date.localeCompare(b.shift_date) ||
        a.shift_start_time.localeCompare(b.shift_start_time)
    );
}

/* ------------------------------------------------------------- the week -- */

export const WEEK_DAYS = 7;

/** Today and the six Berlin days after it, as YYYY-MM-DD. */
export function weekKeys(today: string): string[] {
  return Array.from({ length: WEEK_DAYS }, (_, i) => addDays(today, i));
}

export interface WeekCell {
  day: string;
  scheduled: number;
  /** Headcount still needed on open/part-filled job requests for this hotel and day. */
  unfilled: number;
  /** Nobody scheduled here this day, though the hotel has shifts on other days this week. */
  empty: boolean;
}

export interface WeekRow {
  hotelId: string;
  hotelName: string | null;
  cells: WeekCell[];
}

/**
 * Scheduled shifts per hotel per day over the week, with "thin" days marked.
 *
 * A day is thin only on evidence already in hand -- the honest test (fewer
 * than this hotel usually has on this weekday) needs history the Home does
 * not load, and a guessed baseline would flag normal quiet days and teach
 * people to ignore the marker:
 *
 *   1. UNFILLED: open or part-filled job requests for that hotel and day;
 *      shows the still-needed headcount (needed - confirmed).
 *   2. EMPTY: nobody scheduled that day although the hotel has shifts on
 *      other days this week. A hotel with nothing all week is not flagged.
 */
export function buildWeekStrip(
  assignments: WorkerAssignment[],
  openRequests: WorkRequest[],
  days: string[]
): WeekRow[] {
  const inWeek = new Set(days);
  const rows = new Map<
    string,
    { hotelName: string | null; scheduled: Map<string, number>; unfilled: Map<string, number> }
  >();
  const row = (hotelId: string, name: string | null | undefined) => {
    let r = rows.get(hotelId);
    if (!r) {
      r = { hotelName: name ?? null, scheduled: new Map(), unfilled: new Map() };
      rows.set(hotelId, r);
    } else if (!r.hotelName && name) {
      r.hotelName = name;
    }
    return r;
  };

  for (const a of assignments) {
    if (NOT_SCHEDULED.has(a.status) || !a.day || !inWeek.has(a.day)) continue;
    const r = row(a.hotel_id ?? a.hotel?.id ?? '', a.hotel?.name);
    r.scheduled.set(a.day, (r.scheduled.get(a.day) ?? 0) + 1);
  }
  for (const w of openRequests) {
    if (!OPEN_JOB_STATUSES.includes(w.status) || !inWeek.has(w.shift_date)) continue;
    const open = Math.max(0, w.workers_needed - w.workers_confirmed);
    if (open === 0) continue;
    const r = row(w.hotel_id, w.hotel?.name);
    r.unfilled.set(w.shift_date, (r.unfilled.get(w.shift_date) ?? 0) + open);
  }

  return [...rows.entries()]
    .map(([hotelId, r]) => {
      const hasShifts = r.scheduled.size > 0;
      return {
        hotelId,
        hotelName: r.hotelName,
        cells: days.map((day) => {
          const scheduled = r.scheduled.get(day) ?? 0;
          return {
            day,
            scheduled,
            unfilled: r.unfilled.get(day) ?? 0,
            empty: hasShifts && scheduled === 0,
          };
        }),
      };
    })
    .sort((a, b) => (a.hotelName ?? a.hotelId).localeCompare(b.hotelName ?? b.hotelId));
}

/** Column totals: scheduled and unfilled per day across every hotel. */
export function weekTotals(
  rows: WeekRow[],
  days: string[]
): { day: string; scheduled: number; unfilled: number }[] {
  return days.map((day, i) => ({
    day,
    scheduled: rows.reduce((n, r) => n + r.cells[i].scheduled, 0),
    unfilled: rows.reduce((n, r) => n + r.cells[i].unfilled, 0),
  }));
}

/* ------------------------------------------------------- fill the gaps -- */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

/** Route targets, as constants so route-targets-exist.test.ts checks them. */
export const RAISE_JOB_ROUTE = '/requests/new-broadcast';
export const CALENDAR_ROUTE = '/calendar';

/** expo-router hands a param as string, string[] (repeated key) or undefined. */
export type RouteParam = string | string[] | undefined;
const one = (v: RouteParam): string | undefined => (Array.isArray(v) ? v[0] : v) || undefined;

/**
 * A YYYY-MM-DD that names a real day, or null. Mirrors the web's
 * readCalendarDateParam: Date.UTC silently rolls 2026-02-31 into March, so
 * the round-trip is the validity check -- a link naming a day that does not
 * exist opens today, never a neighbouring day.
 */
export function readDateParam(raw: RouteParam): string | null {
  const v = one(raw);
  if (!v || !DATE_RE.test(v)) return null;
  return addDays(v, 0) === v ? v : null;
}

export interface RaisePrefill {
  hotel_id?: string;
  shift_date?: string;
  shift_start_time?: string;
  shift_end_time?: string;
  headcount?: string;
}

/** Params for the raise-a-job-request screen; empty values are left out. */
export function raiseJobParams(p: RaisePrefill): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) if (v) out[k] = v;
  return out;
}

/** Params that open the calendar on `day` with its placement sheet up for `hotel_id`. */
export function placeWorkerParams(p: { hotel_id: string; day: string }): Record<string, string> {
  return { date: p.day, place: '1', ...(p.hotel_id ? { hotel_id: p.hotel_id } : {}) };
}

/**
 * Reads the prefill back on the form. Anything malformed is DROPPED rather
 * than shown: a hand-edited deep link should leave a field empty, not put
 * text the form's own validation never expected into it.
 */
export function readRaisePrefill(params: Record<string, RouteParam>): RaisePrefill {
  const pick = (k: string, re: RegExp) => {
    const v = one(params[k]);
    return v && re.test(v) ? v : undefined;
  };
  const headcount = one(params.headcount);
  const date = readDateParam(params.shift_date);
  return {
    hotel_id: one(params.hotel_id),
    shift_date: date ?? undefined,
    shift_start_time: pick('shift_start_time', TIME_RE),
    shift_end_time: pick('shift_end_time', TIME_RE),
    headcount: headcount && /^[1-9]\d{0,2}$/.test(headcount) ? headcount : undefined,
  };
}

export function readPlacePrefill(params: Record<string, RouteParam>): {
  day?: string;
  hotel_id?: string;
  open: boolean;
} {
  return {
    day: readDateParam(params.date) ?? undefined,
    hotel_id: one(params.hotel_id),
    open: one(params.place) === '1',
  };
}

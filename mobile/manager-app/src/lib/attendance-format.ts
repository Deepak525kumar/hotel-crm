import type { Attendance, BadgeTone } from '@hotel-crm/mobile-shared';

/**
 * A person's name for an attendance row.
 *
 * The backend nests `worker` on the read paths specifically so a client does
 * not have to call /users/:id -- which is scoped against some callers and
 * would 403. Before those fields existed the checker app rendered
 * `Worker ···abc123`, the last six characters of a cuid, and a verifier could
 * not tell whose attendance they were looking at.
 *
 * Falls back to the id rather than to an empty string: an id is ugly but
 * identifies the row, and a blank line identifies nothing.
 */
export function personName(row: Attendance): string {
  if (row.worker) return `${row.worker.first_name} ${row.worker.last_name}`.trim();
  return row.worker_id;
}

/** Status colour, shared with the other apps' conventions. */
export function attendanceTone(status: string): BadgeTone {
  switch (status) {
    case 'PRESENT':
      return 'success';
    case 'LATE':
    case 'PARTIAL':
      return 'warning';
    case 'ABSENT':
      return 'danger';
    default:
      return 'neutral';
  }
}

/**
 * Localised label for an attendance status.
 *
 * Same defect as the assignment statuses: the raw enum ("NO_SHOW", "PARTIAL")
 * was rendered straight to screen -- a database value, in English, in an app
 * shipped in six languages. `status.partial`, `status.excused` and
 * `status.expected` were added across all four catalogues for this
 * (2026-09-23); present/absent/late already existed.
 *
 * Unknown values fall through to the raw string: an untranslated enum still
 * identifies the row, a blank does not.
 */
export function attendanceStatusLabel(status: string, t: (key: string) => string): string {
  switch (status) {
    case 'EXPECTED':
      return t('status.expected');
    case 'PRESENT':
      return t('status.present');
    case 'ABSENT':
      return t('status.absent');
    case 'LATE':
      return t('status.late');
    case 'PARTIAL':
      return t('status.partial');
    case 'EXCUSED':
      return t('status.excused');
    default:
      return status;
  }
}

/**
 * A check-in or check-out instant as a wall-clock time in Europe/Berlin.
 *
 * Berlin, not the device zone: a regional manager travelling with a phone
 * set to another zone would otherwise read 06:58 for a housekeeper who
 * arrived at 07:58. The list used to show the raw ISO string
 * ("2026-12-11T06:58:03.000Z") -- UTC, so an hour off, and unreadable.
 * A missing time is an em dash: "not yet", which is what an open shift is.
 */
export function clockTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(at);
}

/** Checked in and not yet out: the people on site right now. */
export function isStillCheckedIn(row: Attendance): boolean {
  return Boolean(row.check_in_at) && !row.check_out_at;
}

export type AttendanceRange = 'today' | 'week' | 'month';

/**
 * The day window for a range tag, both ends inclusive, as Berlin days.
 * "week" is the last seven days ending today -- the queue's original default.
 */
export function rangeFor(range: AttendanceRange, today: string): { from: string; to: string } {
  if (range === 'today') return { from: today, to: today };
  if (range === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  const [y, m, d] = today.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 1, d) - 6 * 86_400_000).toISOString().slice(0, 10);
  return { from, to: today };
}

/**
 * The shift day a row belongs to. `day` is the shift's own day (server,
 * 2026-12-17). The fallbacks cover a backend older than that field: Berlin
 * check-in day, then expected_start. Calendar shifts have no expected_start,
 * so that alone left them undated.
 */
export function shiftDayOf(row: Attendance): string {
  if (row.day) return row.day;
  const at = row.check_in_at ?? row.expected_start;
  if (!at) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(at));
}

/** Rows grouped under their shift day, newest day first; order within a day is kept. */
export function groupByShiftDay(rows: Attendance[]): { day: string; rows: Attendance[] }[] {
  const byDay = new Map<string, Attendance[]>();
  for (const row of rows) {
    const day = shiftDayOf(row);
    const list = byDay.get(day);
    if (list) list.push(row);
    else byDay.set(day, [row]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => (a === b ? 0 : a === '' ? 1 : b === '' ? -1 : a < b ? 1 : -1))
    .map(([day, list]) => ({ day, rows: list }));
}

/** The four summary tiles. */
export function attendanceSummary(rows: Attendance[]): { onSite: number; unverified: number; late: number; absent: number } {
  let onSite = 0;
  let unverified = 0;
  let late = 0;
  let absent = 0;
  for (const r of rows) {
    if (isStillCheckedIn(r)) onSite++;
    if (!r.is_verified) unverified++;
    if (r.status === 'LATE') late++;
    if (r.status === 'ABSENT') absent++;
  }
  return { onSite, unverified, late, absent };
}

/** Up to two initials for the row's avatar; '?' when there is no name. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
}

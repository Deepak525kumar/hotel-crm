import i18next from "i18next";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { formatDateTimeLabel, formatDayLabel } from "@/lib/display-dates";
/**
 * Presentation-layer formatting helpers. Centralised so date/number rendering
 * stays consistent across detail views and tables.
 *
 * Dates go through lib/display-dates.ts (owner D14/D25, 2026-12-20): Berlin,
 * the UI language, 24-hour, the year only when it is not this year. These
 * used to call toLocaleString() bare -- the BROWSER's locale and zone, with
 * seconds -- so the same instant read differently per machine.
 */

/** Formats an ISO timestamp as a localized date + time, or "—" when absent/invalid. */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  return isNaN(d.getTime()) ? "—" : formatDateTimeLabel(d, i18next.language);
}

/** Formats an ISO timestamp as a localized date, or "—" when absent/invalid. */
/**
 * A shift's DAY (a Postgres DATE, served as "YYYY-MM-DD" or as midnight UTC),
 * shown as the calendar date it names -- e.g. "Wed, 10 Feb 2027".
 *
 * Not formatDate(): that renders in the browser's zone, so midnight UTC shows
 * as the PREVIOUS day anywhere west of Greenwich. Formatted in UTC on purpose.
 * Added 2026-12-16 when the assignments list showed every calendar placement
 * as "16/12/2026" -- the day it was confirmed -- and nowhere the day the
 * person was actually scheduled to work.
 */
export function formatDayKey(value: string | null | undefined): string {
  if (!value) return "—";
  const key = value.slice(0, 10);
  if (isNaN(new Date(`${key}T00:00:00.000Z`).getTime())) return "—";
  return formatDayLabel(key, i18next.language, { year: "always" });
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return formatDayLabel(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : d, i18next.language, { weekday: false, year: "always" });
}

/**
 * Today's date in the platform CALENDAR timezone (Europe/Berlin), as
 * YYYY-MM-DD -- for comparing against, and setting the `min` of, a
 * `type="date"` input.
 *
 * It used to return the BROWSER's local date, and the name still says so.
 * That was wrong in a way no timezone-agnostic reasoning catches: every
 * date-only field these inputs feed (`CalendarEntry.day`, absence days,
 * shift dates) is resolved server-side in Europe/Berlin, so a manager east
 * of Frankfurt saw a `min` of their own tomorrow and could submit a day the
 * backend then treated as the future. Reported from the field on 2026-08-29
 * at 03:12 IST, when Frankfurt was still on 2026-08-28: a shift placed on
 * "today" could not be checked into, because the server called it a future
 * day. See `todayKeyInCalendarTimezone()` in `lib/calendar.ts`.
 *
 * No timezone conversion happens at the input itself, which is why this is
 * the right fix rather than a papering-over: a date input's `.value` is a
 * bare calendar date with no instant behind it, and `min` is compared as
 * one. Handing it the Frankfurt day simply makes the floor agree with the
 * rule the server will apply.
 *
 * `new Date().toISOString().slice(0, 10)` remains the wrong shortcut for the
 * same underlying reason it always was -- it answers with the UTC date,
 * which is a third zone that matches neither the browser nor Frankfurt.
 */
export function localToday(): string {
  // Name kept only to avoid churning five call sites in a fix that needs to
  // ship; it is wrong and should follow.
  return todayKeyInCalendarTimezone();
}

/**
 * Formats a already-scaled percentage (0–100 from the analytics API) with a
 * `%` suffix, trimming a trailing `.0`. Returns "—" for nullish input.
 */
export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

/** Formats a numeric score to `digits` decimals, or "—" when nullish. */
export function formatScore(
  value: number | null | undefined,
  digits = 1,
): string {
  return value === null || value === undefined ? "—" : value.toFixed(digits);
}

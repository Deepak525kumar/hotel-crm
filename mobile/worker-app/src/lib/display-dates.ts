/**
 * THE way a date or time is shown to a person (owner D14/D25, 2026-12-20).
 *
 * The 2026-12-20 traversal counted ~16 different date formats across the web
 * and the three apps (review-consistency.md CR-1): the browser's locale with
 * seconds on the web, "12/20/26, 2:30 PM" wherever 'en-US' was hard-coded or
 * 'en' fell through to it (CR-17), "2026-12-20 14:30" in the manager app,
 * English month names under a German UI (CR-18), and times in the device's
 * zone rather than Berlin's. The owner's rule:
 *
 *   - Europe/Berlin, always (CALENDAR_TIMEZONE on the server);
 *   - the user's app language, not the device's;
 *   - 24-hour clock, day before month;
 *   - the year only when it is not the current (Berlin) year,
 *     e.g. "So., 20. Dez. 2026, 14:30" / "Sun, 20 Dec, 14:30".
 *
 * Pure: the caller passes the language (i18n.language), so this module
 * imports nothing and is byte-identical in frontend/lib, worker-app,
 * checker-app and mobile/shared -- a guard test pins the copies together.
 *
 * Two kinds of value:
 *   - a DAY KEY "YYYY-MM-DD" (a Postgres DATE: a shift's day, an absence) has
 *     no instant behind it and is formatted in UTC, so it never shifts a day;
 *   - anything else is an instant and is shown as Berlin wall-clock.
 */

export const DISPLAY_TIMEZONE = 'Europe/Berlin';

/**
 * The Intl locale for an app language. Bare 'en' resolves to en-US in every
 * engine -- month first, AM/PM -- which is exactly the "12/20/26" the owner
 * ruled out; en-GB gives "20 Dec 2026, 14:30".
 */
export function intlLocale(lang?: string | null): string {
  const base = (lang ?? '').split(/[-_]/)[0]!.toLowerCase();
  if (!base || base === 'en') return 'en-GB';
  return base;
}

type DateInput = string | number | Date | null | undefined;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

interface Parsed {
  date: Date;
  zone: string;
}

function parse(value: DateInput): Parsed | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string' && DAY_KEY.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) ? null : { date, zone: 'UTC' };
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : { date, zone: DISPLAY_TIMEZONE };
}

function format(date: Date, locale: string, opts: Intl.DateTimeFormatOptions): string {
  try {
    return new Intl.DateTimeFormat(locale, opts).format(date);
  } catch {
    // Hermes ships a trimmed Intl, and assignment-format.ts records a named
    // zone as not reliably available on every device. Every user is in
    // Berlin, so the device's own zone is the honest fallback -- a blank
    // screen is not.
    const rest: Intl.DateTimeFormatOptions = { ...opts };
    delete rest.timeZone;
    return new Intl.DateTimeFormat(locale, rest).format(date);
  }
}

function yearIn(date: Date, zone: string): string {
  return format(date, 'en-CA', { timeZone: zone, year: 'numeric' });
}

type YearRule = 'auto' | 'always' | 'never';

function wantsYear(p: Parsed, rule: YearRule, now: Date): boolean {
  if (rule === 'always') return true;
  if (rule === 'never') return false;
  return yearIn(p.date, p.zone) !== yearIn(now, DISPLAY_TIMEZONE);
}

/** What an absent value reads as. A bare empty cell reads as a bug. */
const NONE = '—';

export interface DayLabelOptions {
  weekday?: 'short' | 'long' | false;
  month?: 'short' | 'long';
  year?: YearRule;
  now?: Date;
}

/** A day: "Sun, 20 Dec" / "So., 20. Dez." (+ the year when not this year). */
export function formatDayLabel(value: DateInput, lang?: string | null, o: DayLabelOptions = {}): string {
  const p = parse(value);
  if (!p) return value ? String(value) : NONE;
  const weekday = o.weekday === undefined ? 'short' : o.weekday;
  return format(p.date, intlLocale(lang), {
    timeZone: p.zone,
    ...(weekday ? { weekday } : {}),
    day: 'numeric',
    month: o.month ?? 'short',
    ...(wantsYear(p, o.year ?? 'auto', o.now ?? new Date()) ? { year: 'numeric' as const } : {}),
  });
}

/** A wall-clock time in Berlin, 24-hour: "14:30". */
export function formatTimeLabel(value: DateInput, lang?: string | null): string {
  const p = parse(value);
  if (!p) return value ? String(value) : NONE;
  return format(p.date, intlLocale(lang), { timeZone: DISPLAY_TIMEZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

export interface DateTimeLabelOptions {
  weekday?: boolean;
  year?: YearRule;
  now?: Date;
}

/** An instant: "20 Dec, 14:30" (weekday on request, year when not this year). */
export function formatDateTimeLabel(value: DateInput, lang?: string | null, o: DateTimeLabelOptions = {}): string {
  const p = parse(value);
  if (!p) return value ? String(value) : NONE;
  return format(p.date, intlLocale(lang), {
    timeZone: DISPLAY_TIMEZONE,
    ...(o.weekday ? { weekday: 'short' as const } : {}),
    day: 'numeric',
    month: 'short',
    ...(wantsYear({ date: p.date, zone: DISPLAY_TIMEZONE }, o.year ?? 'auto', o.now ?? new Date()) ? { year: 'numeric' as const } : {}),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/** A month: "December 2026" / "Dezember 2026". */
export function formatMonthLabel(value: DateInput, lang?: string | null): string {
  const p = parse(value);
  if (!p) return value ? String(value) : NONE;
  return format(p.date, intlLocale(lang), { timeZone: p.zone, month: 'long', year: 'numeric' });
}

import { CALENDAR_TIMEZONE } from '../../../lib/utils.js';

/**
 * DATES AS PEOPLE SAY THEM, on everything Orla shows.
 *
 * Owner, 2026-12-14, looking at "Cancelled 3 shifts on 2026-12-14": the
 * replies are too technical for staff with little technical exposure. The
 * ISO date is how tools and the model exchange days -- it is unambiguous and
 * the model resolves it reliably -- but a housekeeper reads "Mon 14 Dec".
 *
 * Done HERE, in code, on the text about to be shown, and not by a prompt
 * rule: every "use simple words" rule tried in the system prompt cost
 * routing accuracy (router-l1.ts records 54/54 falling to as low as 41/54).
 * A deterministic rewrite costs none.
 *
 * Only the DISPLAY changes. The transcript keeps the ISO form (runTurn
 * records the raw reply), so the replayed history the model reads next turn
 * carries the same unambiguous dates it produced, and the confirmation token
 * hashes the arguments, never this text.
 */

const LOCALES: Record<string, string> = {
  German: 'de-DE',
  English: 'en-GB',
  French: 'fr-FR',
  Ukrainian: 'uk-UA',
  Urdu: 'ur-PK',
  Arabic: 'ar',
};

/** "2026-12-14" -> "Mon 14 Dec" (English) / "Mo., 14. Dez." (German). */
export function plainDate(iso: string, language: string | null, now: Date = new Date()): string {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!, 12));
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== d) return iso;
  const thisYear = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: CALENDAR_TIMEZONE, year: 'numeric' }).format(now)
  );
  return new Intl.DateTimeFormat(LOCALES[language ?? ''] ?? 'en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    // The year only when it is not this year: "Mon 14 Dec" is enough.
    ...(y === thisYear ? {} : { year: 'numeric' }),
  })
    .format(date)
    .replace(/,(?= \d)/, '');
}

/** Every bare YYYY-MM-DD in `text`, rewritten. Times, ids and URLs are left alone. */
export function withPlainDates(text: string, language: string | null, now: Date = new Date()): string {
  if (!text) return text;
  return text.replace(/(?<![\w/.-])(\d{4})-(\d{2})-(\d{2})(?![\w/-])/g, (iso) => plainDate(iso, language, now));
}

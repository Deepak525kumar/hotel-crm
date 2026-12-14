/**
 * A cleaning time as a person says it -> whole minutes (owner, 2026-12-15).
 *
 * "each room takes half an hour", "45 min", "1 hour", "1.5h", "1h 15",
 * "eine halbe Stunde", "1,5 Std", "dreiviertel Stunde", "90". Parsed in code,
 * not by the model: the model passes the words through (`duration: "half an
 * hour"`), so "half an hour" can never become 50 or 0.5.
 *
 * Returns null when the words are not a duration we can read exactly; the
 * tool then asks rather than guesses. Bounds (1..600) are the service's.
 */

const WORD_NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, ein: 1, eine: 1, einer: 1,
  two: 2, zwei: 2, three: 3, drei: 3, four: 4, vier: 4, five: 5, fünf: 5, funf: 5,
  ten: 10, zehn: 10, fifteen: 15, fünfzehn: 15, twenty: 20, zwanzig: 20,
  thirty: 30, dreißig: 30, dreissig: 30, forty: 40, vierzig: 40, 'forty-five': 45, fünfundvierzig: 45,
  sixty: 60, sechzig: 60, ninety: 90, neunzig: 90,
};

const HOUR = /^(h|hr|hrs|hour|hours|std|stunde|stunden)$/;
const MIN = /^(m|min|mins|minute|minutes|minuten)$/;

export function parseDurationMinutes(text: string): number | null {
  let s = text.toLowerCase().trim();
  if (!s) return null;
  s = s.replace(/(\d),(\d)/g, '$1.$2'); // German decimal comma
  s = s.replace(/[–—]/g, '-');

  // Fixed phrases first.
  if (/\b(half an hour|half hour|halbe stunde|halben stunde|eine halbe stunde)\b/.test(s)) return 30;
  if (/\b(quarter of an hour|quarter hour|viertelstunde|viertel stunde)\b/.test(s)) return 15;
  if (/\b(three quarters of an hour|dreiviertel stunde|dreiviertelstunde)\b/.test(s)) return 45;
  if (/\b(an hour and a half|one and a half hours?|eineinhalb stunden?|anderthalb stunden?)\b/.test(s)) return 90;

  // Tokenise into numbers and units: "1h 15", "1 hour 15 minutes", "45min".
  const tokens = s.replace(/(\d)([a-zä]+)/g, '$1 $2').split(/[\s]+/).filter(Boolean);
  let minutes = 0;
  let pending: number | null = null;
  let sawUnit = false;
  let sawNumber = false;
  for (const raw of tokens) {
    const t = raw.replace(/[.,;:!?]+$/, '');
    const n = /^\d+(\.\d+)?$/.test(t) ? Number(t) : WORD_NUMBERS[t];
    if (n !== undefined) {
      if (pending !== null) return null; // two numbers in a row: ambiguous
      pending = n;
      sawNumber = true;
      continue;
    }
    if (HOUR.test(t)) {
      if (pending === null) pending = 1; // "an hour" handled above; bare "hour"
      minutes += pending * 60;
      pending = null;
      sawUnit = true;
      continue;
    }
    if (MIN.test(t)) {
      if (pending === null) return null;
      minutes += pending;
      pending = null;
      sawUnit = true;
      continue;
    }
    // filler words are fine ("each room takes", "about", "pro Zimmer")
  }
  if (pending !== null) {
    // "1h 15" -> trailing number after an hour is minutes; a bare "45" is minutes.
    minutes += pending;
    pending = null;
  }
  if (!sawNumber && !sawUnit) return null;
  const rounded = Math.round(minutes);
  if (!Number.isFinite(rounded) || rounded <= 0) return null;
  return rounded;
}

/** 150 -> "2h 30m", 45 -> "45 min", 60 -> "1h". */
export function formatMinutes(total: number): string {
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

import type { HotelReferenceResult, WorkerReferenceResult } from './worker-reference.js';
/**
 * Pure name-matching helpers, shared by the worker resolver and the team
 * lookup. A separate module so tool tests that mock `worker-reference.js`
 * still get the real matching.
 */

/**
 * Case-, diacritic- and separator-insensitive, so "anna" finds "Anna",
 * "Ünal" finds "unal", and "hotel 1" finds "hotel_1_group_1".
 *
 * The separator rule was added 2026-09-10 after a manager typing "hotel 1"
 * was told no such hotel was in their scope while `hotel_1_group_1` sat in
 * it. Underscores and hyphens are how systems write names; spaces are how
 * people type them, and the difference is not something a user should have
 * to guess. Runs of separators collapse to ONE space so "hotel__1" and
 * "hotel - 1" fold the same way.
 */
export function fold(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/[_\-\s]+/g, ' ')
    .trim();
}

/**
 * Every word of the query appears in the name, in any order.
 *
 * Plain substring matching failed "Ayoubi Tahirullah" against "Tahirullah
 * Ayoubi" -- people say surnames first as often as not, especially reading
 * from a list -- and it failed "Tahir Ayoubi" for the same reason.
 */
export function nameMatches(full: string, needle: string): boolean {
  if (full.includes(needle)) return true;
  const words = needle.split(' ').filter(Boolean);
  if (words.length < 2) return false;
  const parts = full.split(' ');
  return words.every((w) => parts.some((p) => p.startsWith(w)));
}

/** `nameMatches` for callers holding raw strings (folds both sides). */
export function nameMatchesQuery(fullName: string, query: string): boolean {
  const needle = fold(query);
  return needle.length > 0 && nameMatches(fold(fullName), needle);
}

/** `closeNames` for callers holding a raw query. */
export function closeNamesTo(query: string, names: string[], max = 3): string[] {
  return closeNames(fold(query), names, max);
}

/** Levenshtein distance, small strings only (names). */
function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]!;
      prev[j] = Math.min(up + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length]!;
}

/**
 * Names on the roster that are close to what was typed.
 *
 * 2026-12-08, production: an admin typed a worker's name four different ways
 * across a dozen turns and was told "not found" every time, with no hint of
 * who WAS there. A person can recognise their colleague in a short list far
 * more easily than they can guess the spelling the system holds.
 *
 * Each query word is compared with each name word; a name qualifies when its
 * closest word is within a third of the word's length (at least 1, at most 3
 * edits). Best three by distance.
 */
export function closeNames(needle: string, names: string[], max = 3): string[] {
  const words = needle.split(' ').filter((w) => w.length >= 3);
  if (words.length === 0) return [];
  const scored: Array<{ name: string; score: number }> = [];
  for (const name of names) {
    const parts = fold(name).split(' ').filter(Boolean);
    let best = Infinity;
    for (const w of words) {
      for (const p of parts) {
        const limit = Math.min(3, Math.max(1, Math.floor(w.length / 3)));
        const d = editDistance(w, p.slice(0, Math.max(w.length, Math.min(p.length, w.length + limit))));
        if (d <= limit && d < best) best = d;
      }
    }
    if (best !== Infinity) scored.push({ name, score: best });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .slice(0, max)
    .map((s) => s.name);
}

/**
 * The names a person could tap instead of retyping, for an unresolved lookup
 * (2026-12-09).
 *
 * HERE, not in worker-reference.ts beside the result types, for the reason
 * the helpers above are: a dozen tests mock worker-reference.js wholesale,
 * and a function added there is undefined in every one of them. Close names for a miss, the matches for an ambiguity, the
 * caller's own hotels when none was named. All of them come from the
 * caller's own scope -- the same lists `describeUnresolved*` already prints.
 */
export function unresolvedOptions(result: WorkerReferenceResult | HotelReferenceResult): string[] {
  switch (result.status) {
    case 'NOT_FOUND':
      return 'suggestions' in result && result.suggestions ? result.suggestions : [];
    case 'AMBIGUOUS':
      return result.candidates;
    case 'NEEDS_NAME':
      return result.choices;
    default:
      return [];
  }
}

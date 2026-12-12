/**
 * Turns what a manager SAYS about rooms into the hotel's real rooms (ADR-076,
 * room board step 3).
 *
 *   "101-110, 214"     ranges and single rooms
 *   "101 bis 110"      German range
 *   "2. OG" / "floor 2"  a whole floor, by the floor's own name
 *   "Lobby West"       a room with a name
 *
 * The model passes the person's words through; it never decides which rooms
 * exist. Everything is matched against the hotel's room list here, in code,
 * and anything that matches nothing is reported back by name rather than
 * dropped -- "departures 101-110" on a hotel whose 105 does not exist must
 * say so, not quietly save nine rooms.
 *
 * A range matches the rooms whose number falls in it, whatever their padding,
 * and only rooms that EXIST: "101-120" on a floor that stops at 112 is the
 * twelve real rooms plus a note that 113-120 are not on the list.
 *
 * `compactRooms` is the inverse, for the confirmation: real room numbers
 * folded back to "101-112, 214". It only folds numbers that are consecutive
 * integers of the same width, so expanding its output again gives exactly the
 * same rooms -- the confirmed call cannot grow between Yes and execution.
 */

export interface SpecRoom { id: string; number: string; floor: string }
export interface SpecResult { rooms: SpecRoom[]; unknown: string[] }

const MAX_RANGE = 500;

/** The server's room_key: trim + upper-case (housekeeping service roomKey). */
const keyOf = (s: string) => s.trim().toUpperCase();
/** Floor names compared loosely: "2. og", "2.OG" and "2 OG" are one floor. */
const floorKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '');

function tokens(spec: string): string[] {
  const normalised = spec
    .replace(/\s+(bis|to|through|thru)\s+/gi, '-')
    .replace(/\s*[-–]\s*/g, '-');
  return normalised.split(/[,;]|\s+(?:and|und)\s+/i).flatMap((part) => {
    const p = part.trim();
    if (!p) return [];
    const words = p.split(/\s+/);
    // "101 102 103" is three rooms; "Lobby West" is one.
    return words.every((w) => /^\d+(-\d+)?$/.test(w)) ? words : [p];
  });
}

export function resolveRoomSpec(spec: string, hotelRooms: SpecRoom[]): SpecResult {
  const byKey = new Map(hotelRooms.map((r) => [keyOf(r.number), r]));
  const floors = new Map<string, SpecRoom[]>();
  for (const r of hotelRooms) {
    const k = floorKey(r.floor);
    floors.set(k, [...(floors.get(k) ?? []), r]);
  }
  const picked = new Map<string, SpecRoom>();
  const unknown: string[] = [];

  for (const token of tokens(spec)) {
    const exact = byKey.get(keyOf(token));
    if (exact) { picked.set(exact.id, exact); continue; }

    const range = token.match(/^(\d+)-(\d+)$/);
    if (range) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (to < from || to - from + 1 > MAX_RANGE) { unknown.push(token); continue; }
      const hits = hotelRooms.filter((r) => /^\d+$/.test(r.number) && Number(r.number) >= from && Number(r.number) <= to);
      if (hits.length === 0) { unknown.push(token); continue; }
      hits.forEach((r) => picked.set(r.id, r));
      const present = new Set(hits.map((r) => Number(r.number)));
      const missing: number[] = [];
      for (let n = from; n <= to; n++) if (!present.has(n)) missing.push(n);
      if (missing.length) unknown.push(...compactNumbers(missing.map(String)));
      continue;
    }

    // A floor, by name. "floor 2" / "etage 2" also match a floor called "2. OG"
    // or "2", but only when exactly one floor carries that number.
    const fk = floorKey(token);
    let floorRooms = floors.get(fk);
    if (!floorRooms) {
      const n = token.match(/^(?:floor|etage|stock|og)\s*(\d+)$/i)?.[1] ?? token.match(/^(\d+)\.?\s*(?:og|floor|etage|stock)$/i)?.[1];
      if (n) {
        const candidates = [...floors.entries()].filter(([k]) => k === n || k === `${n}og` || k.startsWith(`${n}og`) || k === `floor${n}` || k === `etage${n}`);
        if (candidates.length === 1) floorRooms = candidates[0]![1];
      }
    }
    if (floorRooms) { floorRooms.forEach((r) => picked.set(r.id, r)); continue; }
    unknown.push(token);
  }
  return { rooms: [...picked.values()], unknown };
}

/** Consecutive same-width integers fold to "a-b"; everything else stays as written. */
function compactNumbers(numbers: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < numbers.length) {
    let j = i;
    while (
      j + 1 < numbers.length &&
      /^\d+$/.test(numbers[j]!) && /^\d+$/.test(numbers[j + 1]!) &&
      numbers[j + 1]!.length === numbers[j]!.length &&
      Number(numbers[j + 1]) === Number(numbers[j]) + 1
    ) j++;
    out.push(j > i + 1 ? `${numbers[i]}-${numbers[j]}` : numbers[i]!);
    if (j === i + 1) out.push(numbers[j]!);
    i = j + 1;
  }
  return out;
}

/** Room numbers as a person reads them, in board order: "101-112, 214, Lobby". */
export function compactRooms(rooms: SpecRoom[], order: SpecRoom[]): string {
  const rank = new Map(order.map((r, i) => [r.id, i]));
  const sorted = [...rooms].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  return compactNumbers(sorted.map((r) => r.number)).join(', ');
}

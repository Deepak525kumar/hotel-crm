// Copied from frontend/lib/room-list.ts (pinned equal by room-list.test.ts). The
// apps share no code with the web, and the phone must preview a paste exactly
// as the web does, so the two parsers are kept byte-identical below this header.
/**
 * Parses a pasted room list for the room board setup (ADR-076).
 *
 * Accepted, one per line, mixed freely:
 *   "1. OG: 101-110, 114, 120a"   floor, colon, rooms (ranges and lists)
 *   "1. OG: 101 102 103"          spaces also separate numeric rooms
 *   "EG: Lobby West, Bar"         a name with spaces is one room (commas separate)
 *   "1. OG;101" / "1. OG<TAB>101" / "1. OG,101"   one room per line, as from a spreadsheet
 * Blank lines and lines starting with # are ignored.
 *
 * Why ranges: a 120-room hotel is a dozen lines instead of 120, and a typo
 * shows up as one wrong line. A range keeps the zero-padding of its start
 * ("001-010" stays three digits) and is capped, so "101-1100" is an error
 * rather than a thousand rooms.
 *
 * Rules learned from the step-2 review (2026-12-13), each of which used to
 * produce junk rooms with no error:
 *  - "101 - 110" (spaced dash) was split on whitespace into "101", "-", "110".
 *    Dashes are now normalised before splitting.
 *  - "1a-3a" was imported as ONE room literally named "1a-3a". Anything that
 *    looks like a range but is not a numeric one is now an error.
 *  - "Haus A: EG: 1-5" put a room called "EG:" on floor "Haus A". The floor
 *    is everything before the LAST colon; a row containing a tab or ";" is
 *    always the one-room-per-line form, so "Lager 1:2" as a room is safe.
 *  - The same room under two floors silently ended up on the last one (the
 *    server keeps the last mention). It is now an error naming both floors.
 *
 * Errors carry a `code` and `params`, not English text: the page translates
 * them (housekeeping.parse.*), so a German manager reads German reasons.
 *
 * Caps match the server's zod schema (2000 rooms per import) so the import
 * button is disabled instead of producing a generic 400, and the paste is
 * capped in bytes so a huge accidental paste cannot freeze the tab — the
 * parser runs on every keystroke.
 *
 * Pure function: the page previews the result before anything is sent.
 */
export interface ParsedRoom { floor: string; number: string }
export type ParseErrorCode =
  | "format" | "noFloor" | "floorLong" | "roomLong" | "backwards" | "rangeTooBig"
  | "badRange" | "twoFloors" | "tooMany" | "tooLong";
export interface ParseError { line: number; text: string; code: ParseErrorCode; params: Record<string, string | number> }
export interface ParseResult { rooms: ParsedRoom[]; errors: ParseError[] }

export const MAX_RANGE = 300;
export const MAX_ROOMS = 2000;
export const MAX_CHARS = 200_000;
const ROOM_MAX = 32;
const FLOOR_MAX = 60;

/** The server's room_key: trim + upper-case. Two spellings of one key are one room. */
const keyOf = (room: string) => room.trim().toUpperCase();

type Expanded = string[] | { code: ParseErrorCode; params: Record<string, string | number> };

function expand(token: string): Expanded {
  const t = token.trim();
  if (!t) return [];
  const range = t.match(/^(\d+)-(\d+)$/);
  if (!range) {
    if (/^[A-Za-z0-9]+-[A-Za-z0-9]+$/.test(t) && /\d/.test(t)) return { code: "badRange", params: { token: t } };
    return t.length > ROOM_MAX ? { code: "roomLong", params: { room: t, max: ROOM_MAX } } : [t];
  }
  const [, a, b] = range as unknown as [string, string, string];
  const from = Number(a);
  const to = Number(b);
  if (to < from) return { code: "backwards", params: { token: t } };
  if (to - from + 1 > MAX_RANGE) return { code: "rangeTooBig", params: { token: t, max: MAX_RANGE } };
  const width = a.length;
  return Array.from({ length: to - from + 1 }, (_, i) => String(from + i).padStart(width, "0"));
}

/** "101 - 110" and "101–110" → "101-110". Room part only: a floor may be "Haus A - EG". */
const dashes = (s: string) => s.replace(/\s*[-–]\s*/g, "-");

/** Comma-separated; a part made only of numbers/ranges may also be space-separated. */
function tokensOf(list: string): string[] {
  return dashes(list).split(/[,;]/).flatMap((part) => {
    const p = part.trim();
    if (!p) return [];
    const words = p.split(/\s+/);
    return words.every((w) => /^\d+(-\d+)?$/.test(w)) ? words : [p];
  });
}

export function parseRoomList(input: string): ParseResult {
  const rooms: ParsedRoom[] = [];
  const errors: ParseError[] = [];
  if (input.length > MAX_CHARS) {
    return { rooms, errors: [{ line: 0, text: "", code: "tooLong", params: { max: MAX_CHARS } }] };
  }
  const floorOf = new Map<string, string>();
  const lines = input.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line || line.startsWith("#")) continue;
    const err = (code: ParseErrorCode, params: Record<string, string | number> = {}) =>
      errors.push({ line: i + 1, text: line, code, params });
    let floor: string;
    let tokens: string[];
    if (/[\t;]/.test(line) || !line.includes(":")) {
      const parts = line.split(/\t|;|,/);
      if (parts.length < 2) { err("format"); continue; }
      floor = parts[0]!.trim();
      tokens = parts.slice(1).map((p) => dashes(p).trim()).filter(Boolean);
    } else {
      const colon = line.lastIndexOf(":");
      floor = line.slice(0, colon).trim();
      tokens = tokensOf(line.slice(colon + 1));
    }
    if (!floor) { err("noFloor"); continue; }
    if (floor.length > FLOOR_MAX) { err("floorLong", { max: FLOOR_MAX }); continue; }
    for (const token of tokens) {
      const out = expand(token);
      if (!Array.isArray(out)) { err(out.code, out.params); continue; }
      for (const number of out) {
        const key = keyOf(number);
        const seen = floorOf.get(key);
        if (seen === undefined) {
          floorOf.set(key, floor);
          rooms.push({ floor, number });
        } else if (seen !== floor) {
          err("twoFloors", { room: number, first: seen, second: floor });
        }
        // Same room twice on the same floor: harmless, kept once.
      }
    }
    if (rooms.length > MAX_ROOMS) {
      return { rooms: rooms.slice(0, MAX_ROOMS), errors: [...errors, { line: i + 1, text: line, code: "tooMany", params: { max: MAX_ROOMS } }] };
    }
  }
  return { rooms, errors };
}

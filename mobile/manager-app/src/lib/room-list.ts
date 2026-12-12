// Copied from frontend/lib/room-list.ts (pinned equal by room-list.test.ts). The
// apps share no code with the web, and the phone must preview a paste exactly
// as the web does, so the two parsers are kept byte-identical below this header.
/**
 * Parses a pasted room list for the room board setup (ADR-076).
 *
 * Accepted, one per line, mixed freely:
 *   "1. OG: 101-110, 114, 120a"   floor, colon, rooms (ranges and lists)
 *   "1. OG;101" / "1. OG<TAB>101" / "1. OG,101"   one room per line, as from a spreadsheet
 * Blank lines and lines starting with # are ignored.
 *
 * Why ranges: a 120-room hotel is a dozen lines instead of 120, and a typo
 * shows up as one wrong line. A range keeps the zero-padding of its start
 * ("001-010" stays three digits) and is capped, so "101-1100" is an error
 * rather than a thousand rooms.
 *
 * Pure function: the page previews the result before anything is sent.
 */
export interface ParsedRoom { floor: string; number: string }
export interface ParseResult { rooms: ParsedRoom[]; errors: Array<{ line: number; text: string; reason: string }> }

export const MAX_RANGE = 300;
const ROOM_MAX = 32;
const FLOOR_MAX = 60;

function expand(token: string): string[] | string {
  const t = token.trim();
  if (!t) return [];
  const range = t.match(/^(\d+)\s*[-–]\s*(\d+)$/);
  if (!range) return t.length > ROOM_MAX ? `room "${t}" is longer than ${ROOM_MAX} characters` : [t];
  const [, a, b] = range as unknown as [string, string, string];
  const from = Number(a);
  const to = Number(b);
  if (to < from) return `range ${t} runs backwards`;
  if (to - from + 1 > MAX_RANGE) return `range ${t} has more than ${MAX_RANGE} rooms`;
  const width = a.length;
  return Array.from({ length: to - from + 1 }, (_, i) => String(from + i).padStart(width, "0"));
}

export function parseRoomList(text: string): ParseResult {
  const rooms: ParsedRoom[] = [];
  const errors: ParseResult["errors"] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    let floor: string;
    let rest: string[];
    const colon = line.indexOf(":");
    if (colon > 0) {
      floor = line.slice(0, colon).trim();
      rest = line.slice(colon + 1).split(/[,;\s]+/);
    } else {
      const parts = line.split(/\t|;|,/);
      if (parts.length < 2) {
        errors.push({ line: i + 1, text: line, reason: 'expected "floor: rooms" or "floor;room"' });
        return;
      }
      floor = parts[0]!.trim();
      rest = parts.slice(1);
    }
    if (!floor) return void errors.push({ line: i + 1, text: line, reason: "missing floor name" });
    if (floor.length > FLOOR_MAX) return void errors.push({ line: i + 1, text: line, reason: `floor name is longer than ${FLOOR_MAX} characters` });
    for (const token of rest) {
      const out = expand(token);
      if (typeof out === "string") errors.push({ line: i + 1, text: line, reason: out });
      else out.forEach((number) => rooms.push({ floor, number }));
    }
  });
  return { rooms, errors };
}

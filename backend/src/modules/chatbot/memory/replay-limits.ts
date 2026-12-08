/**
 * Replay limits, shared by the reader (`transcript.ts`) and the prompt
 * builder (`router-l1.ts`).
 *
 * A module of its own so the prompt builder can apply the same cap without
 * importing the database layer: `buildMessages` is pure, and tests that pin
 * it should not need a Prisma mock.
 */

/** One replayed message. `buildMessages` decides how each role is presented. */
export interface ReplayEntry {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Per-reply ceiling. A reply is usually one or two sentences; the long ones
 * are rosters and reports, whose detail the model can re-read with a tool and
 * should not be re-sent on every later step of every later turn.
 */
export const MAX_REPLAYED_REPLY_CHARS = 600;

/** Shortened at a word boundary where there is one, and marked as shortened. */
export function capReply(text: string): string {
  if (text.length <= MAX_REPLAYED_REPLY_CHARS) return text;
  const cut = text.slice(0, MAX_REPLAYED_REPLY_CHARS - 1);
  const space = cut.lastIndexOf(' ');
  return `${space > MAX_REPLAYED_REPLY_CHARS / 2 ? cut.slice(0, space) : cut}…`;
}

import { classifyConfirmationReply } from './confirmation-language.js';

/**
 * Answers the person can tap under a reply (2026-12-09).
 *
 * Every option comes from a name or hotel lookup that found close matches,
 * several matches, or no name at all, in the caller's OWN scope
 * (`reference-precheck.ts`). It is only ever sent back as the person's next
 * message -- it carries no token, no id and no authority -- so the controls
 * here are about what a tap must never be able to do.
 *
 * NOT FROM THE MODEL. An `orla.ask_user` tool -- the model asking its own
 * question with options -- was built and measured on 2026-12-09 and not
 * shipped: merely OFFERING it took the live routing check from 109/110 to
 * 101/110, the model answering in prose where it used to act (it called the
 * tool once in 110 cases). CHATBOT_HANDOFF §6d has the numbers.
 *
 *   - NEVER A CONFIRMATION. An option that reads as "yes" or "no" to a
 *     pending write is dropped: typed "yes" approves a parked write
 *     (confirmation-language.ts), and a button must not be a way to do that
 *     by accident. `runTurn` also shows no options at all while a
 *     confirmation is waiting.
 *   - NO IDS. A cuid in a label is never something a person said.
 *   - SHORT AND FEW. Sixty characters, four options: a button, not a
 *     paragraph, and a choice a person can take in at a glance.
 */
export const MAX_SUGGESTIONS = 4;
export const MAX_SUGGESTION_CHARS = 60;

export function cleanSuggestions(raw: ReadonlyArray<unknown> | undefined | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const text = item.replace(/\s+/g, ' ').trim();
    if (text.length === 0 || text.length > MAX_SUGGESTION_CHARS) continue;
    if (/\bc[a-z0-9]{20,}\b/.test(text)) continue;
    if (classifyConfirmationReply(text) !== 'unrelated') continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length === MAX_SUGGESTIONS) break;
  }
  return out;
}

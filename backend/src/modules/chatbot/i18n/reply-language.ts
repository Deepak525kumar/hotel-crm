/**
 * Which language Orla answers in (owner decision D24, 2026-12-20).
 *
 * In order:
 *  1. `User.preferred_language`, the language the person chose in the app --
 *     an explicit choice beats any guess (see actorLanguage() for the
 *     2026-09-10 replay where guessing answered English questions in German);
 *  2. the language of what they wrote, when it is clearly German or English
 *     (detectWritingLanguage);
 *  3. English, which is what every reply was before this existed, so an
 *     ambiguous message changes nothing.
 *
 * The apps do not send their UI language with a chat request, so there is no
 * better signal between 1 and 2.
 */
import type { ActorContext } from '../tools/actor.js';
import { detectWritingLanguage } from '../orchestrator/reference-precheck.js';

export const REPLY_LANGUAGES = ['de', 'en', 'ar', 'fr', 'uk', 'ur'] as const;
export type ReplyLanguage = (typeof REPLY_LANGUAGES)[number];

export function isReplyLanguage(code: unknown): code is ReplyLanguage {
  return typeof code === 'string' && (REPLY_LANGUAGES as readonly string[]).includes(code);
}

export async function preferredReplyLanguage(actor: ActorContext): Promise<ReplyLanguage | null> {
  try {
    const { getPrisma } = await import('../../../lib/db.js');
    const row = await getPrisma().user.findUnique({
      where: { id: actor.userId },
      select: { preferred_language: true },
    });
    return isReplyLanguage(row?.preferred_language) ? row!.preferred_language as ReplyLanguage : null;
  } catch {
    return null;
  }
}

export async function resolveReplyLanguage(actor: ActorContext, texts: readonly string[] = []): Promise<ReplyLanguage> {
  const chosen = await preferredReplyLanguage(actor);
  if (chosen) return chosen;
  const written = detectWritingLanguage(texts);
  if (written === 'German') return 'de';
  return 'en';
}

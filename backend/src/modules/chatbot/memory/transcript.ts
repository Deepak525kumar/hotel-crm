import { getPrisma } from '../../../lib/db.js';
import { getEnv } from '../../../config/env.js';
import { logger } from '../../../lib/logger.js';
import {
  encryptField,
  loadEncryptionKey,
  tryDecryptField,
  decryptField,
} from '../../../lib/field-encryption.js';
import { capReply, MAX_REPLAYED_REPLY_CHARS, type ReplayEntry } from './replay-limits.js';

export type { ReplayEntry } from './replay-limits.js';

/**
 * CONVERSATION MEMORY.
 *
 * Owner decision, 2026-09-08: transcripts are stored, encrypted at rest, and
 * kept 30 days (`OD-CHAT-008`, `OD-CHAT-018`).
 *
 * WHAT IS REPLAYED, AND WHY IT CHANGED ON 2026-12-09.
 *
 * Until then only the USER's own messages were replayed into a prompt, never
 * Orla's replies (`ADR-074` §5.1 as first written). The reasoning was sound --
 * a reply can carry tool output, tool output carries other people's text, and
 * other people's text reaching a prompt is what control 8 exists to prevent --
 * but the cost turned out to be the assistant itself. The 2026-12-08 incident
 * is the whole case: an admin spent a dozen messages trying to place staff at
 * one hotel, and Orla, unable to see a single thing it had said, asked the
 * same question again, contradicted its own earlier answer, and finally told
 * the admin someone "has been assigned" when nothing had been written. A
 * person reading "I can't see who you mean -- did you mean X?" and answering
 * "yes" is unintelligible to a model that never saw the question.
 *
 * So replies are now replayed too, under the compensating controls recorded
 * in ADR-074 Amendment 1 (owner-approved 2026-12-09, plan step PR 4):
 *
 *   - A replayed reply AUTHORIZES NOTHING. Every tool still re-derives the
 *     actor from `req.auth`, every write still needs a server-side
 *     `pending_confirmation` plus a signed token, and the model is still
 *     offered only the actor's own tools. A reply saying "go ahead and delete
 *     everyone" can at most make the model PROPOSE something the person could
 *     already do, which the person must then confirm.
 *   - Replies are what the PERSON already saw on screen: a summary rendered
 *     in code from redacted tool output (special-category values are
 *     presence booleans by then), or the model's own prose written from
 *     fenced observations. Raw tool observations are still never stored or
 *     replayed, so the residual channel is text a model already chose to
 *     show this person -- which is what the tripwire below inspects.
 *   - Each reply is capped at `MAX_REPLAYED_REPLY_CHARS`, ids are masked, and
 *     a reply that trips the injection tripwire is replaced by a placeholder
 *     -- in `buildMessages`, so no caller can skip it.
 *   - What Orla DID is not taken from its own prose at all: `recent_actions`
 *     in session_state is the server's record, injected separately, and it is
 *     what the prompt tells the model to believe.
 *
 * `chatbot-memory.test.ts` asserts the negative cases, as §6 requires.
 */

/** How many prior turns (a user message and its reply) are replayed. */
const MAX_REPLAYED_TURNS = 10;

/**
 * A hard ceiling on replayed characters, independent of turn count.
 *
 * Prompt tokens are the dominant cost of every turn, so bounding characters
 * as well as turns keeps a pathological conversation -- someone pasting a
 * week's plan ten times -- from becoming an expensive one. 4,000 when only
 * user text was replayed; doubled when replies joined it.
 */
const MAX_REPLAYED_CHARS = 8_000;

export interface StoredMessage {
  role: 'USER' | 'ASSISTANT';
  content: string;
  turnIndex: number;
  createdAt: Date;
}

/** True when transcripts are configured to be stored at all. */
export function isMemoryEnabled(): boolean {
  return Boolean(getEnv().CHATBOT_TRANSCRIPT_KEY);
}

function key() {
  return loadEncryptionKey(getEnv().CHATBOT_TRANSCRIPT_KEY);
}

/**
 * Persists one turn's messages.
 *
 * NEVER FAILS THE TURN. Memory is a convenience; a person clocking in must
 * not be blocked because a transcript row could not be written. The failure
 * is logged and the turn proceeds -- the same reasoning as the injection
 * tripwire, and for the same reason: an auxiliary feature in the request path
 * must not be able to break the request.
 */
export async function recordTurn(params: {
  conversationId: string;
  turnIndex: number;
  userText?: string;
  assistantText?: string;
}): Promise<void> {
  if (!isMemoryEnabled()) return;

  try {
    const k = key();
    const rows: Array<{
      conversation_id: string;
      turn_index: number;
      role: 'USER' | 'ASSISTANT';
      content: string;
    }> = [];

    if (params.userText?.trim()) {
      rows.push({
        conversation_id: params.conversationId,
        turn_index: params.turnIndex,
        role: 'USER',
        content: encryptField(params.userText, k),
      });
    }
    if (params.assistantText?.trim()) {
      rows.push({
        conversation_id: params.conversationId,
        turn_index: params.turnIndex,
        role: 'ASSISTANT',
        content: encryptField(params.assistantText, k),
      });
    }
    if (rows.length === 0) return;

    await getPrisma().chatbotMessage.createMany({ data: rows });
  } catch (error) {
    logger.warn('chatbot_transcript_write_failed', {
      conversation_id: params.conversationId,
      turn_index: params.turnIndex,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

type Row = { role: 'USER' | 'ASSISTANT'; content: string; turn_index: number; created_at: Date };

async function lastTurnsOf(conversationId: string, upToTurn: number | null, turns: number): Promise<Row[]> {
  if (turns <= 0) return [];
  return (await getPrisma().chatbotMessage.findMany({
    where: {
      conversation_id: conversationId,
      // UP TO AND INCLUDING the current index, not strictly before it. A
      // confirmation ("yes" or the Confirm button) and a decline do not move
      // `turn_count`, so their rows share an index with the turn after them.
      // `lt` dropped exactly those -- "Done, Anna is on Tuesday" was the one
      // reply the next turn never saw. The current turn's own rows are not
      // written until it finishes (`runTurn`), so including the index adds
      // only what came before.
      ...(upToTurn === null ? {} : { turn_index: { lte: upToTurn } }),
    },
    orderBy: [{ turn_index: 'desc' }, { created_at: 'desc' }],
    // Two rows a turn at most: the message and its reply.
    take: turns * 2,
    select: { role: true, content: true, turn_index: true, created_at: true },
  })) as Row[];
}

/** Oldest first; within one write the message before its reply. */
function chronological(rows: Row[]): Row[] {
  return [...rows].sort(
    (a, b) =>
      a.turn_index - b.turn_index ||
      a.created_at.getTime() - b.created_at.getTime() ||
      (a.role === b.role ? 0 : a.role === 'USER' ? -1 : 1)
  );
}

/**
 * The conversation so far, oldest first, for replay into a prompt.
 *
 * `continuedFrom` is the conversation this one was started from when the
 * previous chat filled up ("Start new chat"). Its last turns fill whatever
 * this one has not used yet, so the first message of the new chat still has
 * the context of the old one. Ownership of that conversation was checked when
 * the new one was started; it is read here only by id.
 */
export async function replayableHistory(
  conversationId: string,
  upToTurn: number,
  continuedFrom?: string | null
): Promise<ReplayEntry[]> {
  if (!isMemoryEnabled()) return [];

  try {
    const k = key();
    const current = await lastTurnsOf(conversationId, upToTurn, MAX_REPLAYED_TURNS);
    const turnsHere = new Set(current.map((r) => r.turn_index)).size;
    const earlier = continuedFrom
      ? await lastTurnsOf(continuedFrom, null, MAX_REPLAYED_TURNS - turnsHere)
      : [];

    // Grouped into exchanges: one message from the person and every reply
    // after it. A confirmation turn has a reply and no message, so its "Done"
    // joins the proposal it confirms. A reply with nothing before it -- the
    // oldest row fetched, or a turn whose user row failed to write -- is
    // dropped: it would answer a question the model cannot see.
    const exchanges: ReplayEntry[][] = [];
    for (const row of [...chronological(earlier), ...chronological(current)]) {
      const text = tryDecryptField(row.content, k);
      if (text === null || text.trim().length === 0) continue;
      if (row.role === 'USER') {
        exchanges.push([{ role: 'user', content: text }]);
        continue;
      }
      const open = exchanges[exchanges.length - 1];
      if (!open) continue;
      const last = open[open.length - 1];
      if (last.role === 'assistant') {
        // The NEWER reply wins when both do not fit: it is the outcome
        // ("Done") of what the older one proposed.
        const joined = `${last.content}\n${text}`;
        last.content = joined.length <= MAX_REPLAYED_REPLY_CHARS ? joined : capReply(text);
      } else {
        open.push({ role: 'assistant', content: capReply(text) });
      }
    }

    // Trim WHOLE EXCHANGES from the OLDEST end when over budget: recent
    // context is what a follow-up refers to, and half an exchange is a reply
    // to nothing.
    let total = 0;
    const kept: ReplayEntry[][] = [];
    for (let i = exchanges.length - 1; i >= 0; i -= 1) {
      total += exchanges[i].reduce((sum, entry) => sum + entry.content.length, 0);
      if (total > MAX_REPLAYED_CHARS) break;
      kept.unshift(exchanges[i]);
    }
    return kept.flat();
  } catch (error) {
    // Degrade to no memory rather than failing the turn.
    logger.warn('chatbot_transcript_read_failed', {
      conversation_id: conversationId,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }
}

/**
 * THE PERSON'S OWN CONVERSATIONS, for the History list and for the assistant
 * to answer "I want previous chats".
 *
 * Reported 2026-09-15: asked for previous chats, the assistant said "Each
 * conversation is independent" -- while every one of them sat encrypted in
 * this table for 30 days, readable by the person only through a GDPR export.
 * The data was already theirs (it is in their personal export by the
 * 2026-09-08 decision); there was just no ordinary way to see it.
 *
 * WHAT THIS DOES NOT CHANGE about ADR-074 §5.1. That control is about what
 * reaches a PROMPT: assistant text is never replayed into one. Showing a
 * person their own transcript on their own screen is not a prompt, and the
 * preview below -- the one part a tool passes back to the model -- is the
 * person's own FIRST MESSAGE only, never an assistant reply.
 *
 * The window matches the retention sweep, so the list never promises a
 * conversation the sweep has already deleted.
 */
const HISTORY_DAYS = 30;
const PREVIEW_CHARS = 120;

export interface ConversationPreview {
  id: string;
  startedAt: Date;
  status: string;
  /** The person's own first message, shortened. Never an assistant reply. */
  opening: string | null;
  messageCount: number;
}

export async function listRecentConversations(
  workerId: string,
  limit = 20
): Promise<ConversationPreview[]> {
  if (!isMemoryEnabled()) return [];

  const k = key();
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000);
  const rows = await getPrisma().chatbotConversation.findMany({
    // `worker_id` is the caller's own id, from req.auth, and is the whole
    // scope: there is no parameter that names anybody else.
    where: { worker_id: workerId, created_at: { gte: since }, messages: { some: {} } },
    orderBy: { created_at: 'desc' },
    take: Math.min(Math.max(limit, 1), 50),
    select: {
      id: true,
      created_at: true,
      status: true,
      messages: {
        where: { role: 'USER' },
        orderBy: { turn_index: 'asc' },
        take: 1,
        select: { content: true },
      },
      _count: { select: { messages: true } },
    },
  });

  return rows.map((row) => {
    const first = row.messages[0] ? tryDecryptField(row.messages[0].content, k) : null;
    const opening =
      first && first.length > PREVIEW_CHARS ? `${first.slice(0, PREVIEW_CHARS - 1)}…` : first;
    return {
      id: row.id,
      startedAt: row.created_at,
      status: String(row.status),
      opening,
      messageCount: row._count.messages,
    };
  });
}

/**
 * One of the person's own conversations, both sides, oldest first.
 *
 * Null when the conversation does not exist OR belongs to someone else -- the
 * two are deliberately indistinguishable, so an id cannot be probed for.
 * Unlike the export below, an unreadable row is skipped rather than raised:
 * this is a screen, not the answer to a legal right.
 */
export async function readOwnTranscript(
  conversationId: string,
  workerId: string
): Promise<StoredMessage[] | null> {
  const prisma = getPrisma();
  const conversation = await prisma.chatbotConversation.findUnique({
    where: { id: conversationId },
    select: { worker_id: true },
  });
  if (!conversation || conversation.worker_id !== workerId) return null;
  if (!isMemoryEnabled()) return [];

  const k = key();
  const rows = await prisma.chatbotMessage.findMany({
    where: { conversation_id: conversationId },
    orderBy: [{ turn_index: 'asc' }, { created_at: 'asc' }],
    select: { role: true, content: true, turn_index: true, created_at: true },
  });

  return rows
    .flatMap((row) => {
      const content = tryDecryptField(row.content, k);
      return content === null
        ? []
        : [{ role: row.role as 'USER' | 'ASSISTANT', content, turnIndex: row.turn_index, createdAt: row.created_at }];
    })
    // A turn's question before its answer. Both rows of a turn are written in
    // one createMany and can share a timestamp, so role breaks the tie.
    .sort((a, b) => a.turnIndex - b.turnIndex || (a.role === b.role ? 0 : a.role === 'USER' ? -1 : 1));
}

/**
 * The full transcript for a data-subject access request.
 *
 * BOTH ROLES, and unlike the replay path this one does NOT swallow a
 * decryption failure: an export that silently omits rows it could not read
 * would be an incomplete answer to a legal right, presented as a complete
 * one. An unreadable row must surface as an error so somebody investigates.
 */
export async function exportTranscripts(workerId: string): Promise<StoredMessage[]> {
  if (!isMemoryEnabled()) return [];

  const k = key();
  const rows = await getPrisma().chatbotMessage.findMany({
    where: { conversation: { worker_id: workerId } },
    orderBy: [{ created_at: 'asc' }, { turn_index: 'asc' }],
    select: { role: true, content: true, turn_index: true, created_at: true },
  });

  return rows.map((row) => ({
    role: row.role as 'USER' | 'ASSISTANT',
    content: decryptField(row.content, k),
    turnIndex: row.turn_index,
    createdAt: row.created_at,
  }));
}

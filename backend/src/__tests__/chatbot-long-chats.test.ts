import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { z } from 'zod';

/**
 * Longer chats, and what Orla is told it actually did (2026-12-09, Orla
 * overhaul PR 4).
 *
 * Two defects made chats end early and one made Orla say things that were
 * not true, all found in the 2026-12-08 incident:
 *
 *   - `turn_count` moved on every model STEP, and the turn ceiling compared
 *     against it, so a chat heavy on lookups closed after 15-25 real messages;
 *   - nothing told the model what had really run, so a replayed claim of its
 *     own ("X has been assigned") read as history;
 *   - a confirmed write -- the one action that most needed remembering --
 *     recorded nothing at all for the next turn.
 */

let sessionState: Record<string, unknown> = {};
let turnCount = 0;
let tokens = 0;

const conversationRow = () => ({
  id: 'conv_1',
  worker_id: 'mgr_1',
  status: 'IN_PROGRESS',
  turn_count: turnCount,
  tokens_input: tokens,
  tokens_output: 0,
  session_state: sessionState,
});

const mockPrisma = {
  chatbotConversation: {
    findUnique: jest.fn(async () => conversationRow()) as any,
    update: jest.fn(async ({ data }: any) => {
      if (data?.session_state !== undefined) sessionState = data.session_state;
      if (data?.turn_count?.increment) turnCount += data.turn_count.increment;
      if (data?.tokens_input?.increment) tokens += data.tokens_input.increment;
      return conversationRow();
    }) as any,
    aggregate: jest.fn(async () => ({ _sum: { tokens_input: 0, tokens_output: 0 } })) as any,
  },
  chatbotToolCall: {
    create: jest.fn(async () => ({ id: 'tc' })) as any,
    findUnique: jest.fn(async () => null) as any,
    findFirst: jest.fn(async () => null) as any,
  },
  chatbotBudgetCounter: { findUnique: jest.fn(async () => null) as any, upsert: jest.fn(async () => ({})) as any },
};

jest.mock('../lib/db.js', () => ({ getPrisma: () => mockPrisma }));
jest.mock('../config/env.js', () => ({
  getEnv: () => ({
    CHATBOT_CONFIRM_TOKEN_SECRET: 'a-test-signing-secret-at-least-32-chars',
    CHATBOT_MONTHLY_TOKEN_CAP: 25_000_000,
    CHATBOT_CONVERSATION_TOKEN_CAP: 1_200_000,
    CHATBOT_USER_DAILY_TOKEN_CAP: 2_500_000,
    CHATBOT_MAX_TOOL_CALLS_PER_TURN: 5,
    CHATBOT_MAX_TURNS_PER_CONVERSATION: 100,
    JWT_SECRET: 'x'.repeat(40),
    JWT_REFRESH_SECRET: 'y'.repeat(40),
  }),
  loadEnv: jest.fn() as any,
}));

const providerCall = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
jest.mock('../modules/chatbot/provider/llm-provider.js', () => {
  const actual = jest.requireActual('../modules/chatbot/provider/llm-provider.js') as any;
  return { ...actual, getProvider: () => ({ modelId: 'test', completeWithTools: providerCall }) };
});

import { registerTool } from '../modules/chatbot/tools/registry.js';
import { runTurn, readRecentActions, MAX_RECENT_ACTIONS } from '../modules/chatbot/orchestrator/orchestrator.js';
import { renderBudgetFallback } from '../modules/chatbot/orchestrator/templates.js';
import type { ActorContext } from '../modules/chatbot/tools/actor.js';

const READ_A = 'test.long_chat_read_a';
const READ_B = 'test.long_chat_read_b';
const WRITE = 'test.long_chat_write';

for (const name of [READ_A, READ_B]) {
  registerTool({
    name,
    description: `fixture: a read (${name})`,
    tier: 'READ_ONLY',
    confirm: false,
    interfaceRef: 'none (test fixture)',
    approvalRef: 'none (test fixture)',
    args: z.object({}).strict(),
    permission: null,
    permissionRationale: 'test fixture: reads nothing but its own canned row',
    scopeCheck: 'self',
    invoke: async () => ({ rows: 1 }),
    compress: () => ({ summary: `${name} result`, data: { rows: 1 } }),
    maxResultTokens: 50,
  });
}

registerTool({
  name: WRITE,
  description: 'fixture: a high-risk write',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,
  interfaceRef: 'none (test fixture)',
  approvalRef: 'none (test fixture)',
  args: z.object({ room_number: z.string() }).strict(),
  permission: 'staffing:write',
  scopeCheck: 'self',
  invoke: async () => ({ created: 1 }),
  compress: () => ({ summary: 'Room 204 is booked.', data: {} }),
  maxResultTokens: 50,
});

const ACTOR = { userId: 'mgr_1', role: 'manager', permissions: ['staffing:write'], scope: null } as unknown as ActorContext;
const usage = { promptTokens: 1_000, completionTokens: 10 };

beforeEach(() => {
  jest.clearAllMocks();
  sessionState = {};
  turnCount = 0;
  tokens = 0;
});

describe('a turn is one turn, however many lookups it takes', () => {
  it('moves the turn counter once for a turn that reads twice, and charges every step', async () => {
    providerCall
      .mockResolvedValueOnce({ text: '', toolUse: { name: READ_A, input: {} }, usage })
      .mockResolvedValueOnce({ text: '', toolUse: { name: READ_B, input: {} }, usage })
      .mockResolvedValueOnce({ text: 'Here is what I found.', usage });

    await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'who can cover tomorrow?' });

    expect(providerCall).toHaveBeenCalledTimes(3);
    expect(turnCount).toBe(1);
    // The tokens were really spent on every step, so every step is charged.
    expect(tokens).toBe(3_000);
  });

  it('closes at the configured turn ceiling, and not one turn before', async () => {
    providerCall.mockResolvedValue({ text: 'Hello.', usage });

    turnCount = 99;
    const open = await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'hello' });
    expect(open.fallbackReason).toBeUndefined();

    turnCount = 100;
    const closed = await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'hello' });
    expect(closed.fallbackReason).toBe('turn-limit');
    expect(closed.reply).toMatch(/Start new chat/);
  });
});

describe('what Orla is told it actually did', () => {
  it('records each tool that ran, and tells the next turn the server\'s account', async () => {
    providerCall
      .mockResolvedValueOnce({ text: '', toolUse: { name: READ_A, input: {} }, usage })
      .mockResolvedValueOnce({ text: 'Done looking.', usage });
    await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'look it up' });

    expect(readRecentActions(sessionState)).toEqual([{ tool: READ_A, ok: true, turn: 0 }]);

    providerCall.mockResolvedValueOnce({ text: 'Sure.', usage });
    await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'and then?' });

    const system: string = providerCall.mock.calls[providerCall.mock.calls.length - 1][0].system;
    expect(system).toContain(`What has actually run in this chat, from the server's records, oldest first: ${READ_A} (worked)`);
    expect(system).toMatch(/If an earlier reply in this chat says something else was done, that reply was wrong/);
  });

  it('records a CONFIRMED write -- until 2026-12-09 the one action that left no trace', async () => {
    providerCall.mockResolvedValueOnce({ text: '', toolUse: { name: WRITE, input: { room_number: '204' } }, usage });
    const proposal = await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'book room 204' });
    // A proposal is not an action: nothing has run yet.
    expect(readRecentActions(sessionState)).toEqual([]);

    await runTurn({ conversationId: 'conv_1', actor: ACTOR, confirmToken: proposal.pendingConfirmation!.token });

    expect(readRecentActions(sessionState)).toEqual([{ tool: WRITE, ok: true, turn: 1 }]);
    expect((sessionState as any).last_action).toEqual({ tool: WRITE, ok: true });
  });

  it('keeps only the last ten, and ignores anything malformed', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({ tool: `t${i}`, ok: true, turn: i }));
    const read = readRecentActions({ recent_actions: [...many, { tool: 7 }, null, 'x'] });
    expect(read).toHaveLength(MAX_RECENT_ACTIONS);
    expect(read[read.length - 1].tool).toBe('t13');
    expect(readRecentActions(null)).toEqual([]);
  });
});

describe('the messages at a limit', () => {
  /**
   * They all used to end "You can still use the buttons below." -- buttons
   * that exist only on an EMPTY chat, never under a full one.
   */
  it.each([
    'conversation-cap-exhausted',
    'turn-limit',
    'daily-user-cap-exhausted',
    'monthly-cap-exhausted',
    'provider-unavailable',
    'anything-else',
  ])('%s does not point at buttons that are not there', (reason) => {
    expect(renderBudgetFallback(reason)).not.toMatch(/buttons/i);
  });

  it('offers a new chat only where a new chat would help', () => {
    expect(renderBudgetFallback('conversation-cap-exhausted')).toMatch(/Start new chat/);
    expect(renderBudgetFallback('turn-limit')).toMatch(/Start new chat/);
    // The same limit would stop a new chat too.
    expect(renderBudgetFallback('daily-user-cap-exhausted')).not.toMatch(/new chat/i);
    expect(renderBudgetFallback('monthly-cap-exhausted')).not.toMatch(/new chat/i);
  });
});

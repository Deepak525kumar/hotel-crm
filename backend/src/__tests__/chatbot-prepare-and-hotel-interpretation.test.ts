import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { z } from 'zod';

/**
 * Two orchestrator behaviours added 2026-12-11 at the owner's request:
 *
 * 1. `ToolRegistration.prepare` -- a tool decides, BEFORE the confirmation,
 *    what the server must decide rather than the model (who is free for "3
 *    cleaners at East"). What it returns is what the confirmation shows and
 *    what a Yes executes; anything the model put in those fields is replaced.
 * 2. "assign to east" -- a hotel resolved from a partial name is stated as an
 *    interpretation the person is confirming.
 *
 * Harness copied from chatbot-confirm-resolves-references.test.ts.
 */

let sessionState: Record<string, unknown> = {};
const conversationRow = () => ({
  id: 'conv_1',
  worker_id: 'mgr_1',
  status: 'IN_PROGRESS',
  turn_count: 1,
  tokens_input: 0,
  tokens_output: 0,
  session_state: sessionState,
});

const mockPrisma = {
  chatbotConversation: {
    findUnique: jest.fn(async () => conversationRow()) as any,
    update: jest.fn(async ({ data }: any) => {
      if (data?.session_state !== undefined) sessionState = data.session_state;
      return conversationRow();
    }) as any,
    aggregate: jest.fn(async () => ({ _sum: { tokens_input: 0, tokens_output: 0 } })) as any,
  },
  chatbotToolCall: {
    create: jest.fn(async () => ({ id: 'tc_1' })) as any,
    findUnique: jest.fn(async () => null) as any,
    findFirst: jest.fn(async () => null) as any,
  },
  chatbotBudgetCounter: {
    findUnique: jest.fn(async () => null) as any,
    upsert: jest.fn(async () => ({})) as any,
  },
};

jest.mock('../lib/db.js', () => ({ getPrisma: () => mockPrisma }));
jest.mock('../config/env.js', () => ({
  getEnv: () => ({
    CHATBOT_CONFIRM_TOKEN_SECRET: 'a-test-signing-secret-at-least-32-chars',
    CHATBOT_MONTHLY_TOKEN_CAP: 25_000_000,
    CHATBOT_CONVERSATION_TOKEN_CAP: 120_000,
    CHATBOT_USER_DAILY_TOKEN_CAP: 250_000,
    CHATBOT_MAX_TOOL_CALLS_PER_TURN: 5,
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

const mockResolveHotel = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
const mockResolveWorker = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
jest.mock('../modules/chatbot/tools/worker-reference.js', () => ({
  resolveHotelReference: mockResolveHotel,
  resolveWorkerReference: mockResolveWorker,
  describeUnresolvedHotel: (r: any) =>
    r.status === 'NOT_FOUND' ? `No hotel matching "${r.query}" is in your scope.` : 'Which hotel?',
  describeUnresolved: (r: any) => `No worker matching "${r.query}".`,
}));

const writeInvoke = jest.fn(async () => ({ placed: true })) as any;
const prepareFn = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;

import { registerTool } from '../modules/chatbot/tools/registry.js';
import { runTurn } from '../modules/chatbot/orchestrator/orchestrator.js';
import type { ActorContext } from '../modules/chatbot/tools/actor.js';

const TOOL = 'test.prepared_pick';
registerTool({
  name: TOOL,
  description: 'fixture: a high-risk write whose people are picked by the server',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,
  interfaceRef: 'none (test fixture)',
  approvalRef: 'none (test fixture)',
  args: z
    .object({
      hotel_name: z.string().optional(),
      day: z.string(),
      count: z.number(),
      picked: z.array(z.string()).optional(),
    })
    .strict(),
  permission: 'staffing:write',
  scopeCheck: 'none',
  prepare: prepareFn as any,
  confirmFooter: 'Yes puts them on. If you would rather choose, tap No and tell me the names.',
  afterDecline: 'Who should I put on instead? Tell me the names.',
  confirmAlternatives: (args: any) => [`Open a job request for ${args.count} cleaners`, 'Yes', 'x'.repeat(61)],
  invoke: writeInvoke,
  compress: (raw: unknown) => ({ summary: 'placed', data: raw }),
  maxResultTokens: 50,
});

const ACTOR = {
  userId: 'mgr_1',
  role: 'manager',
  permissions: ['staffing:write'],
  scope: null,
} as unknown as ActorContext;

const ask = (input: Record<string, unknown>, text = '3 cleaners at east on 17 September') => {
  providerCall.mockResolvedValue({
    text: '',
    toolUse: { name: TOOL, input },
    usage: { promptTokens: 10, completionTokens: 2 },
  });
  return runTurn({ conversationId: 'conv_1', actor: ACTOR, text });
};

beforeEach(() => {
  jest.clearAllMocks();
  sessionState = {};
  mockResolveHotel.mockResolvedValue({ status: 'RESOLVED', hotelId: 'h1', name: 'Hollyday IN East' });
  prepareFn.mockImplementation(async (args: any) => ({ args: { ...args, picked: ['Anna Free', 'Ben Free', 'Cara Free'] } }));
});

const pending = () => (sessionState['pending_confirmation'] as any) ?? null;

describe('prepare: the server decides before anyone is asked', () => {
  it('shows and parks exactly what prepare returned, replacing the model\'s own picks', async () => {
    const result = await ask({ hotel_name: 'east', day: '2026-09-17', count: 3, picked: ['Mallory Chosen'] });

    expect(prepareFn).toHaveBeenCalledTimes(1);
    // prepare sees the CANONICAL hotel: references are resolved first.
    expect((prepareFn.mock.calls[0]![0] as any).hotel_name).toBe('Hollyday IN East');
    expect(pending()?.args?.picked).toEqual(['Anna Free', 'Ben Free', 'Cara Free']);
    expect(result.reply).toMatch(/Anna Free/);
    expect(result.reply).not.toMatch(/Mallory/);
    expect(result.pendingConfirmation?.summary).toBe(result.reply);
    expect(writeInvoke).not.toHaveBeenCalled();
  });

  it('ends with the tool\'s own yes/no line instead of the generic one', async () => {
    const result = await ask({ hotel_name: 'east', day: '2026-09-17', count: 3 });
    expect(result.reply).toMatch(/tap No and tell me the names\.$/);
  });

  it('a refusal from prepare parks nothing and offers its options as buttons', async () => {
    prepareFn.mockResolvedValue({
      refused: { code: 'NOT_FOUND', message: 'Only 2 workers are free.', nextAction: 'ask_user' },
      options: ['Hollyday IN East'],
    });
    const result = await ask({ hotel_name: 'east', day: '2026-09-17', count: 3 });
    expect(result.reply).toBe('Only 2 workers are free.');
    expect(result.pendingConfirmation).toBeUndefined();
    expect(pending()).toBeNull();
    expect(result.suggestions).toEqual(['Hollyday IN East']);
  });

  it('a prepare that throws parks nothing -- there is nothing honest to show', async () => {
    prepareFn.mockRejectedValue(new Error('db down'));
    const result = await ask({ hotel_name: 'east', day: '2026-09-17', count: 3 });
    expect(result.pendingConfirmation).toBeUndefined();
    expect(pending()).toBeNull();
    expect(result.reply).toMatch(/nothing was changed/i);
  });

  it('prepared arguments that do not fit the schema are refused, not parked', async () => {
    prepareFn.mockResolvedValue({ args: { day: '2026-09-17', count: 'three' } });
    const result = await ask({ hotel_name: 'east', day: '2026-09-17', count: 3 });
    expect(result.pendingConfirmation).toBeUndefined();
    expect(pending()).toBeNull();
  });

  it('a typed "no" adds the tool\'s follow-up question', async () => {
    await ask({ hotel_name: 'east', day: '2026-09-17', count: 3 });
    expect(pending()).not.toBeNull();
    const result = await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'no' });
    expect(result.reply).toBe('Cancelled. Nothing has been changed. Who should I put on instead? Tell me the names.');
    expect(writeInvoke).not.toHaveBeenCalled();
  });
});

describe('"assign to east": a partial hotel name is confirmed in words', () => {
  it('says which hotel it took "east" to mean, first', async () => {
    const result = await ask({ hotel_name: 'east', day: '2026-09-17', count: 3 });
    expect(result.reply.split('\n')[0]).toBe('By "east" I take it you mean Hollyday IN East.');
  });

  it('says nothing extra when the full name was given', async () => {
    const result = await ask({ hotel_name: 'Hollyday IN East', day: '2026-09-17', count: 3 }, '3 cleaners at Hollyday IN East on 17 September');
    expect(result.reply).not.toMatch(/I take it you mean/);
  });
});

describe('the third choice beside Yes and No (job request)', () => {
  it('sends the tool\'s own alternatives with the confirmation, filtered like any chip', async () => {
    const result = await ask({ hotel_name: 'east', day: '2026-09-17', count: 3 });
    // "Yes" reads as an approval and the long one breaks the chip limit:
    // both are dropped, whatever the tool returned.
    expect(result.pendingConfirmation?.alternatives).toEqual(['Open a job request for 3 cleaners']);
    // Ordinary suggestions are still withheld beside a confirmation.
    expect(result.suggestions).toBeUndefined();
  });

  it('tapping it drops the waiting confirmation instead of approving it', async () => {
    await ask({ hotel_name: 'east', day: '2026-09-17', count: 3 });
    expect(pending()).not.toBeNull();
    providerCall.mockResolvedValue({ text: 'What times is the shift?', toolUse: null, usage: { promptTokens: 5, completionTokens: 5 } });
    await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'Open a job request for 3 cleaners' });
    expect(pending()).toBeNull();
    expect(writeInvoke).not.toHaveBeenCalled();
  });
});


describe('interpretedFromOwnWords (model already wrote the full hotel name)', () => {
  // Live run 2026-12-11: the model resolved "quillon" itself, so typed-vs-
  // canonical saw no difference and the confirmation never named the hotel.
  it('quotes the word the person used', async () => {
    const { interpretedFromOwnWords } = await import('../modules/chatbot/orchestrator/orchestrator.js');
    expect(interpretedFromOwnWords('Quillon East Hotel', 'put 3 cleaners at quillon on friday')).toEqual({
      typed: 'quillon',
      name: 'Quillon East Hotel',
    });
  });
  it('says nothing when they wrote the full name, or nothing of theirs matches', async () => {
    const { interpretedFromOwnWords } = await import('../modules/chatbot/orchestrator/orchestrator.js');
    expect(interpretedFromOwnWords('Quillon East Hotel', 'put 3 at Quillon East Hotel')).toBeUndefined();
    expect(interpretedFromOwnWords('Quillon East Hotel', 'put 3 at the hotel')).toBeUndefined();
  });
});

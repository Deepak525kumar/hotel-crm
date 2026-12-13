import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { z } from 'zod';

/**
 * Tappable options, and no claimed change that nothing made (2026-12-09,
 * Orla overhaul PR 5).
 *
 * From the 2026-12-08 incident:
 *
 *   - Every "I couldn't find X -- did you mean Y?" made the admin retype the
 *     whole request. The close names were already computed; now they are
 *     buttons.
 *   - "Tahirullah has been assigned to Hollyday IN East" went out with nothing
 *     written. The guard's patterns MATCHED that sentence -- the guard stood
 *     down because the previous turn's name lookup had succeeded, and a
 *     successful READ counted as "the last action worked".
 */

let sessionState: Record<string, unknown> = {};
const conversationRow = () => ({
  id: 'conv_1',
  worker_id: 'mgr_1',
  status: 'IN_PROGRESS',
  turn_count: 3,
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

// The lookups themselves are tested in chatbot-worker-reference.test.ts; here
// the question is only what the orchestrator does with a refusal's options.
const precheck = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
jest.mock('../modules/chatbot/orchestrator/reference-precheck.js', () => ({
  ...(jest.requireActual('../modules/chatbot/orchestrator/reference-precheck.js') as object),
  precheckReferences: (...a: any[]) => precheck(...a),
  // The prompt's context reads; empty is all these tests need.
  actorHotelNames: async () => [],
  actorWorkerNames: async () => [],
}));

import { registerTool } from '../modules/chatbot/tools/registry.js';
import { runTurn, lastWriteSucceeded, withoutUnsafeSuggestions } from '../modules/chatbot/orchestrator/orchestrator.js';
import { cleanSuggestions } from '../modules/chatbot/orchestrator/suggestions.js';
import { isUnbackedActionClaim, renderUnbackedClaim } from '../modules/chatbot/orchestrator/templates.js';
import { unresolvedOptions } from '../modules/chatbot/tools/name-match.js';
import type { ActorContext } from '../modules/chatbot/tools/actor.js';

const READ = 'test.options_read';
const WRITE = 'test.options_place';

registerTool({
  name: READ,
  description: 'fixture: a name lookup',
  tier: 'READ_ONLY',
  confirm: false,
  interfaceRef: 'none (test fixture)',
  approvalRef: 'none (test fixture)',
  args: z.object({}).strict(),
  permission: null,
  permissionRationale: 'test fixture: reads nothing but its own canned row',
  scopeCheck: 'self',
  invoke: async () => ({ found: 1 }),
  compress: () => ({ summary: 'Found 1.', data: {} }),
  maxResultTokens: 50,
});

registerTool({
  name: WRITE,
  description: 'fixture: place a worker',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,
  interfaceRef: 'none (test fixture)',
  approvalRef: 'none (test fixture)',
  args: z.object({ worker_name: z.string() }).strict(),
  permission: 'staffing:write',
  scopeCheck: 'self',
  invoke: async () => ({ created: 1 }),
  compress: () => ({ summary: 'Placed.', data: {} }),
  maxResultTokens: 50,
});

const ACTOR = { userId: 'mgr_1', role: 'manager', permissions: ['staffing:write'], scope: null } as unknown as ActorContext;
const usage = { promptTokens: 100, completionTokens: 10 };

beforeEach(() => {
  jest.clearAllMocks();
  sessionState = {};
});

describe('the false-claim guard', () => {
  it('no longer stands down because a READ worked -- the 2026-12-08 hole', async () => {
    sessionState = { last_action: { tool: READ, ok: true } };
    providerCall.mockResolvedValueOnce({ text: 'Tahirullah has been assigned to Hotel Adler.', usage });

    const result = await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'assign him' });

    expect(result.reply).toBe(renderUnbackedClaim());
  });

  it('still stands down after a WRITE really succeeded, where the claim is true', async () => {
    sessionState = { last_action: { tool: WRITE, ok: true } };
    providerCall.mockResolvedValueOnce({ text: 'Yes, Anna has been placed on Tuesday.', usage });

    const result = await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'did it work?' });

    expect(result.reply).toBe('Yes, Anna has been placed on Tuesday.');
  });

  it('treats a failed write, a read and an unknown tool as nothing changed', () => {
    expect(lastWriteSucceeded({ tool: WRITE, ok: false })).toBe(false);
    expect(lastWriteSucceeded({ tool: READ, ok: true })).toBe(false);
    expect(lastWriteSucceeded({ tool: 'no.such_tool', ok: true })).toBe(false);
    expect(lastWriteSucceeded(null)).toBe(false);
    expect(lastWriteSucceeded({ tool: WRITE, ok: true })).toBe(true);
  });

  it.each([
    'Tahirullah has been assigned.',
    'Anna is now on the schedule for Tuesday.',
    'Anna is now scheduled.',
    'I successfully placed Anna on Monday.',
    'Anna ist jetzt eingeplant.',
    'Die Schicht wurde erfolgreich eingetragen.',
  ])('recognises the shapes the old patterns missed: %s', (text) => {
    expect(isUnbackedActionClaim(text)).toBe(true);
  });

  it.each([
    'Who should I put on Monday?',
    'Anna is available on Tuesday.',
    'Nothing has been changed yet. Tap Yes to do it, or No to stop.',
    'Do you want me to place Anna on Tuesday?',
  ])('leaves an honest answer alone: %s', (text) => {
    expect(isUnbackedActionClaim(text)).toBe(false);
  });
});

describe('options from a name or hotel that did not resolve', () => {
  it('offers the close names as buttons instead of a retype', async () => {
    precheck.mockResolvedValueOnce({
      status: 'REFUSED',
      message: 'I couldn\'t find "Tahirulah" on the team. Did you mean Tahir Ullah?',
      options: ['Tahir Ullah'],
    });
    providerCall.mockResolvedValueOnce({ text: '', toolUse: { name: WRITE, input: { worker_name: 'Tahirulah' } }, usage });

    const result = await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'put tahirulah on monday' });

    expect(result.suggestions).toEqual(['Tahir Ullah']);
    expect(result.pendingConfirmation).toBeUndefined();
  });

  it('shows none when a lookup has nothing close to offer', async () => {
    precheck.mockResolvedValueOnce({ status: 'REFUSED', message: 'No one by that name.' });
    providerCall.mockResolvedValueOnce({ text: '', toolUse: { name: WRITE, input: { worker_name: 'Zed' } }, usage });

    const result = await runTurn({ conversationId: 'conv_1', actor: ACTOR, text: 'put zed on monday' });

    expect(result.suggestions).toBeUndefined();
  });

  it('takes them from every unresolved shape, all from the caller\'s own lists', () => {
    expect(unresolvedOptions({ status: 'NOT_FOUND', query: 'x', suggestions: ['Anna Braun'] })).toEqual(['Anna Braun']);
    expect(unresolvedOptions({ status: 'NOT_FOUND', query: 'x' })).toEqual([]);
    expect(unresolvedOptions({ status: 'AMBIGUOUS', query: 'anna', candidates: ['Anna Braun', 'Anna Weber'] })).toEqual([
      'Anna Braun',
      'Anna Weber',
    ]);
    expect(unresolvedOptions({ status: 'NEEDS_NAME', choices: ['Hotel Adler', 'Hotel Krone'] })).toEqual([
      'Hotel Adler',
      'Hotel Krone',
    ]);
  });
});

describe('what a tap can never do', () => {
  /**
   * A typed "yes" approves a parked write (confirmation-language.ts). A button
   * must never be a way to do that by accident.
   */
  it('shows no options at all while a confirmation is waiting', () => {
    const result = withoutUnsafeSuggestions({
      reply: 'Place Anna on Tuesday?',
      status: 'IN_PROGRESS' as any,
      route: 'L1',
      pendingConfirmation: { token: 't', summary: 's', toolName: WRITE },
      suggestions: ['Anna Braun'],
    });
    expect(result.suggestions).toBeUndefined();
  });

  it('drops an option that reads as yes or no to a confirmation', () => {
    expect(cleanSuggestions(['yes', 'Ja', 'ok', 'no', 'cancel', 'Anna Braun'])).toEqual(['Anna Braun']);
  });

  it('drops ids, blanks, over-long labels and repeats, and keeps four at most', () => {
    expect(
      cleanSuggestions([
        'Shift cmxf44mni01b413k9ikxdvrdp',
        '   ',
        'x'.repeat(61),
        'Anna Braun',
        'anna braun',
        'Hotel Adler',
        'Hotel Krone',
        'Hotel Linde',
        'Hotel Post',
        42,
      ])
    ).toEqual(['Anna Braun', 'Hotel Adler', 'Hotel Krone', 'Hotel Linde']);
  });
});

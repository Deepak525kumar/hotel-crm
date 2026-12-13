import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import type { Request, Response, NextFunction } from 'express';

/**
 * L0 — the deterministic, zero-LLM path, end to end through the real router
 * stack: HTTP → controller → service → orchestrator → executor → the real
 * assignmentService.
 *
 * The claim under test is the one that makes this useful before any API key
 * exists: a worker can ask for their shifts and get a correct, correctly
 * scoped answer with **no provider configured at all**.
 */

let testAuth: any = null;
let conversationRow: any = null;
let lastAssignmentWhere: any = null;
let providerCalls = 0;
/** Earlier conversations, by id, for "Start new chat" carry-over. */
let earlierConversations: Record<string, any> = {};

jest.mock('../lib/logger.js', () => ({
  logger: {
    info: jest.fn() as jest.MockedFunction<(...args: any[]) => any>,
    warn: jest.fn() as jest.MockedFunction<(...args: any[]) => any>,
    debug: jest.fn() as jest.MockedFunction<(...args: any[]) => any>,
    error: jest.fn() as jest.MockedFunction<(...args: any[]) => any>,
  },
}));

jest.mock('../config/env.js', () => ({
  getEnv: () => ({
    NODE_ENV: 'test',
    CHATBOT_MONTHLY_TOKEN_CAP: 1000000,
    CHATBOT_CONVERSATION_TOKEN_CAP: 25000,
    CHATBOT_USER_DAILY_TOKEN_CAP: 60000,
    CHATBOT_MAX_TOOL_CALLS_PER_TURN: 5,
    // Generous on purpose: these suites fire many requests in a tight loop
    // and are not testing the rate limiter. Omitting them is not harmless --
    // guardrails/rate-limit.ts now throws rather than let express-rate-limit
    // silently substitute its own default of 5.
    CHATBOT_RATE_LIMIT_WINDOW_MS: 60000,
    CHATBOT_TURN_RATE_LIMIT_MAX: 10000,
    CHATBOT_ACTION_RATE_LIMIT_MAX: 10000,
  }),
  loadEnv: jest.fn() as jest.MockedFunction<(...args: any[]) => any>,
}));

jest.mock('../lib/db.js', () => {
  const prisma: any = {
    chatbotConversation: {
      create: async ({ data }: any) => {
        conversationRow = { id: 'c1', turn_count: 0, tokens_input: 0, tokens_output: 0, ...data };
        return conversationRow;
      },
      findUnique: async () => conversationRow,
      findFirst: async ({ where }: any) => {
        const row = earlierConversations[where.id];
        return row && row.worker_id === where.worker_id ? row : null;
      },
      update: async ({ data }: any) => {
        if (data.turn_count?.increment) conversationRow.turn_count += data.turn_count.increment;
        if (data.status) conversationRow.status = data.status;
        return conversationRow;
      },
      aggregate: async () => ({ _sum: { tokens_input: 0, tokens_output: 0 } }),
    },
    chatbotBudgetCounter: { findUnique: async () => null, upsert: async () => ({}) },
    workerAssignment: {
      findMany: async ({ where }: any) => {
        lastAssignmentWhere = where;
        return [
          {
            id: 'a1',
            worker_id: 'w1',
            hotel_id: 'h1',
            work_request_id: null,
            job_request_id: null,
            rework_of_assignment_id: null,
            assigned_by_id: 'mgr1',
            status: 'CONFIRMED',
            confirmed_at: new Date('2026-06-01T00:00:00Z'),
            started_at: null,
            completed_at: null,
            cancelled_at: null,
            cancellation_reason: null,
            updated_at: new Date('2026-06-01T00:00:00Z'),
          },
        ];
      },
      count: async () => 1,
    },
    roomsCompletedEntry: { findMany: async () => [] },
    user: { findMany: async () => [] },
    // AssignmentService.list() nests hotel details and shift times in the DTO
    // (so a worker can see where and when their shift is), which the
    // assignments.list_mine tool reaches through. Empty results keep these
    // fixtures' assertions about the reply text unchanged.
    hotel: { findMany: async () => [] },
    jobRequest: { findMany: async () => [] },
    auditLog: { create: async () => ({}) },
    $transaction: async (cb: (tx: any) => Promise<unknown>) => cb(prisma),
  };
  return { getPrisma: () => prisma };
});

jest.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    (req as any).auth = testAuth;
    (req as any).requestId = 'req_test';
    next();
  },
}));

import express from 'express';
import request from 'supertest';
import chatbotRouter from '../modules/chatbot/routes.js';
import { AppError } from '../lib/errors.js';
import { setProvider, getProvider } from '../modules/chatbot/provider/llm-provider.js';
import { matchL0, commandManifest, normalize } from '../modules/chatbot/orchestrator/router-l0.js';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/chatbot', chatbotRouter);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof AppError ? err.statusCode : 500;
    res.status(status).json({ error: err.name, message: err.message });
  });
  return app;
}

const WORKER = { userId: 'w1', role: 'worker', permissions: ['staffing:read'], scope: null };

beforeEach(() => {
  testAuth = WORKER;
  conversationRow = null;
  lastAssignmentWhere = null;
  providerCalls = 0;
  setProvider(null);
});

describe('L0 phrase matching', () => {
  it('matches known phrases regardless of case and punctuation', () => {
    expect(matchL0('My Shifts')?.id).toBe('my_shifts');
    expect(matchL0('  what are my shifts?  ')?.id).toBe('my_shifts');
    expect(matchL0('Meine Schichten')?.id).toBe('my_shifts');
  });

  it('does NOT guess at an unrecognized phrase (falls through to L1)', () => {
    expect(matchL0('can someone cover my thursday')).toBeUndefined();
    expect(matchL0('')).toBeUndefined();
  });

  it('normalizes consistently', () => {
    expect(normalize('  My   SHIFTS!! ')).toBe('my shifts');
  });

  it('exposes a manifest for the client to render as chips', () => {
    expect(commandManifest().map((c) => c.id)).toContain('my_shifts');
  });
});

describe('L0 end to end with NO provider configured', () => {
  it('answers "my shifts" correctly, spending zero LLM calls', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});
    expect(started.status).toBe(201);

    const res = await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({ text: 'my shifts' });

    expect(res.status).toBe(200);
    expect(res.body.data.route).toBe('L0');
    expect(res.body.data.toolInvoked).toBe('assignments.list_mine');
    // The reply is the ANSWER now, not a count. "1 shift found" was true and
    // useless -- a worker asking about their shifts wants the day, the time
    // and the hotel (2026-09-10). The day is the durable part to assert; the
    // fixture has no times, which is itself a real state and must read as
    // "time not set" rather than an invented hour.
    // Shown as people say it (plain-dates.ts, 2026-12-14).
    expect(res.body.data.reply).toContain('Mon 1 Jun');
    expect(res.body.data.reply).not.toMatch(/\d shift(s)? found/);
    expect(getProvider()).toBeNull(); // proves no provider was involved
    expect(providerCalls).toBe(0);
  });

  it('resolves a chip tap by id without parsing any text', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});
    const res = await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({ command_id: 'my_shifts' });

    expect(res.status).toBe(200);
    expect(res.body.data.route).toBe('L0');
  });

  it('still enforces self-scoping on the L0 path', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});
    await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({ text: 'my shifts' });

    // L0 is a cheaper route to the same boundary, not a bypass.
    expect(lastAssignmentWhere?.worker_id).toBe('w1');
  });

  it('works for a caller with the REAL worker permission set (regression)', async () => {
    // The defect this guards: assignments.list_mine once required
    // `staffing:read`, which WORKER does not hold — so the tool built for
    // workers denied every worker, and every suite passed because they all
    // fabricated the permission. Uses the real set, not an invented one.
    const { ROLE_PERMISSIONS } = await import('../config/constants.js');
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});
    testAuth = {
      userId: 'w1',
      role: 'worker',
      permissions: [...(ROLE_PERMISSIONS.WORKER ?? [])],
      scope: null,
    };

    const res = await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({ text: 'my shifts' });

    expect(res.status).toBe(200);
    expect(res.body.data.route).toBe('L0');
    expect(res.body.data.toolInvoked).toBe('assignments.list_mine');
    expect(lastAssignmentWhere?.worker_id).toBe('w1');
  });

  it('degrades gracefully on free text instead of erroring', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});
    const res = await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({ text: 'who can cover the kitchen this weekend' });

    expect(res.status).toBe(200);
    expect(res.body.data.route).toBe('none');
    // The durable property is that the person is pointed at something that
    // ACTUALLY EXISTS on screen -- a row of buttons. The old wording said
    // "quick commands", a name no client uses, which sends someone looking
    // for a control that is not there (2026-09-10).
    expect(res.body.data.reply).toMatch(/buttons/i);
    expect(res.body.data.reply).not.toMatch(/quick commands|checklist/i);
  });
});

describe('conversation self-scoping (RULE-CHAT-09)', () => {
  it('refuses a turn on another worker’s conversation', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});

    testAuth = { userId: 'intruder', role: 'worker', permissions: ['staffing:read'], scope: null };
    const res = await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({ text: 'my shifts' });

    expect(res.body.data.reply).toBe('You do not have access to that.');
    expect(lastAssignmentWhere).toBeNull();
  });

  /**
   * A FINISHED CONVERSATION IS NOT A PERMISSION PROBLEM.
   *
   * Reported from production 2026-09-12: once a conversation closed, every
   * later message in it -- "hello", "how are you" -- came back "You do not
   * have access to that.", forever. False, and unactionable: no permission
   * change fixes it, and the message never mentions the one thing that does.
   */
  it('tells a person whose conversation has closed how to start again', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});

    conversationRow.status = 'FALLBACK_TRIGGERED';

    const res = await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({ text: 'hello' });

    expect(res.body.data.reply).not.toMatch(/do not have access/);
    expect(res.body.data.reply).toMatch(/has finished/);
    // The remedy, named -- this is the whole point of splitting the message.
    // Since 2026-12-09 it is the button the clients put under a closed chat.
    expect(res.body.data.reply).toMatch(/Start new chat/);
    // And the signals the clients now watch: the status, so they stop posting
    // to the dead id, and the reason, which is what shows the button.
    expect(res.body.data.status).toBe('FALLBACK_TRIGGERED');
    expect(res.body.data.fallbackReason).toBe('conversation-closed');
  });

  /**
   * "START NEW CHAT" CARRIES ON (2026-12-09). The new conversation records
   * which one it continues and takes its record of what already ran -- but
   * only from the caller's OWN conversation, and never a parked write.
   */
  describe('starting a new chat from a full one', () => {
    beforeEach(() => {
      earlierConversations = {
        mine: {
          id: 'mine',
          worker_id: 'w1',
          session_state: {
            recent_actions: [{ tool: 'calendar.place_worker', ok: true, turn: 3 }],
            pending_confirmation: { tool_name: 'calendar.place_worker', args: {}, turn_index: 4 },
          },
        },
        theirs: {
          id: 'theirs',
          worker_id: 'someone-else',
          session_state: { recent_actions: [{ tool: 'users.find_team_member', ok: true, turn: 1 }] },
        },
      };
    });

    it('carries the record of what ran, and never a pending confirmation', async () => {
      const res = await request(makeApp()).post('/chatbot/conversations').send({ continue_from: 'mine' });

      expect(res.status).toBe(201);
      expect(conversationRow.session_state.continued_from).toBe('mine');
      expect(conversationRow.session_state.recent_actions).toEqual([
        { tool: 'calendar.place_worker', ok: true, turn: 3 },
      ]);
      // Approval belongs to the turn that proposed it.
      expect(conversationRow.session_state.pending_confirmation).toBeUndefined();
    });

    it('treats somebody else\'s conversation exactly like an unknown id', async () => {
      const theirs = await request(makeApp()).post('/chatbot/conversations').send({ continue_from: 'theirs' });
      expect(theirs.status).toBe(201);
      expect(conversationRow.session_state.continued_from).toBeUndefined();
      expect(conversationRow.session_state.recent_actions).toBeUndefined();

      const unknown = await request(makeApp()).post('/chatbot/conversations').send({ continue_from: 'nope' });
      // Same status, same shape: the response cannot tell the two apart.
      expect(unknown.status).toBe(theirs.status);
      expect(Object.keys(unknown.body.data).sort()).toEqual(Object.keys(theirs.body.data).sort());
    });
  });

  it('reports how full the conversation is, for the "getting long" note', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});
    conversationRow.tokens_input = 20000; // of a 25,000 cap in this env

    const res = await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({ text: 'my shifts' });

    expect(res.body.data.usage).toEqual({ conversationPct: 80 });
  });

  it('refuses an outcome read for another worker’s conversation', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});

    testAuth = { userId: 'intruder', role: 'worker', permissions: ['staffing:read'], scope: null };
    const res = await request(app).get(`/chatbot/conversations/${started.body.data.id}`);
    expect(res.status).toBe(403);
  });

  it('returns outcome only — never a transcript (OD-CHAT-008 still open)', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});
    const res = await request(app).get(`/chatbot/conversations/${started.body.data.id}`);

    expect(Object.keys(res.body.data).sort()).toEqual(['id', 'purpose', 'status']);
  });
});

describe('request validation', () => {
  it('requires exactly one of text or command_id', async () => {
    const app = makeApp();
    const started = await request(app).post('/chatbot/conversations').send({});
    const both = await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({ text: 'my shifts', command_id: 'my_shifts' });
    const neither = await request(app)
      .post(`/chatbot/conversations/${started.body.data.id}/messages`)
      .send({});

    expect(both.status).toBe(422);
    expect(neither.status).toBe(422);
  });

  it('refuses a worker-chosen conversation purpose (Security FIND-NEW-002)', async () => {
    const res = await request(makeApp())
      .post('/chatbot/conversations')
      .send({ purpose: 'GDPR_SUBJECT_RIGHTS' });

    expect(res.status).toBe(422);
  });
});

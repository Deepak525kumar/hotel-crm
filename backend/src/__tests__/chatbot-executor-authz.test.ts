import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { actorHasPermission } from '../modules/chatbot/tools/executor.js';
import { listTools, offeredTo } from '../modules/chatbot/tools/registry.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import type { Request, Response, NextFunction } from 'express';

/**
 * The authorization boundary for backend-chatbot (SPEC-CHATBOT-001,
 * ADR-053 item 3).
 *
 * This suite exists BEFORE any model is wired, deliberately. The executor is
 * the one place where an untrusted tool request becomes a real service call,
 * so it is proven first — with zero AI in the loop — and whatever the model
 * path later produces is subject to exactly what is asserted here.
 *
 * What is guarded:
 *  - the allow-list (an invented tool name never executes)
 *  - argument validation (strict schema; unexpected keys rejected)
 *  - the forbidden-argument invariant (no identity/role/scope/permission and
 *    no `internalBypass` may ever arrive as a tool argument)
 *  - live permission checking against req.auth.permissions
 *  - that a self-scoped caller cannot reach another worker's rows, because
 *    the owning service re-narrows by actor.userId
 */

let testAuth: {
  userId: string;
  role: string;
  permissions?: string[];
  scope?: unknown;
} | null = null;

// Rows the mocked assignment query returns, per worker id.
const ASSIGNMENT_ROWS = [
  { id: 'a1', worker_id: 'w1', hotel_id: 'h1' },
  { id: 'a2', worker_id: 'w2', hotel_id: 'h1' },
];

// Captured so a test can assert what the service was actually asked for —
// the difference between "returned nothing" and "was correctly narrowed".
let lastAssignmentWhere: Record<string, unknown> | null = null;
let lastAuditRow: Record<string, unknown> | null = null;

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
    FEATURE_CHATBOT: true,
    JWT_SECRET: 'test-secret-key-minimum-32-characters-long',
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

jest.mock('../config/feature-flags.js', () => ({
  // Room board cutover switch (step 6): off, as in production today.
  isRoomBoardEnabled: () => false,
  isChatbotEnabled: () => true,
  isEmploymentRecordEnabled: () => false,
  isJobDispatchPhase2Enabled: () => false,
  isGD02MatrixEnabled: () => false,
  isConsentGateEnabled: () => false,
  getConsentGateRoles: () => [],
}));

jest.mock('../lib/db.js', () => {
  const prisma: any = {
    workerAssignment: {
      findMany: async ({ where }: any) => {
        lastAssignmentWhere = where;
        return ASSIGNMENT_ROWS.filter((row) => {
          if (where?.worker_id && row.worker_id !== where.worker_id) return false;
          if (where?.hotel_id?.in && !where.hotel_id.in.includes(row.hotel_id)) return false;
          if (typeof where?.hotel_id === 'string' && row.hotel_id !== where.hotel_id) return false;
          return true;
        }).map((row) => ({
          ...row,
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
          rooms_completed_entry: null,
        }));
      },
      count: async () => 2,
    },
    // Reached only when list() returns rows (batched lookup, not N+1).
    roomsCompletedEntry: { findMany: async () => [] },
    user: { findMany: async () => [] },
    // AssignmentService.list() nests hotel details and shift times in the DTO
    // (so a worker can see where and when their shift is), which the
    // assignments.list_mine tool reaches through. Empty results keep these
    // fixtures' assertions about the reply text unchanged.
    hotel: { findMany: async () => [] },
    jobRequest: { findMany: async () => [] },
    auditLog: {
      create: async ({ data }: any) => {
        lastAuditRow = data;
        return data;
      },
    },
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
import { z } from 'zod';
import chatbotRouter from '../modules/chatbot/routes.js';
import { registerTool } from '../modules/chatbot/tools/registry.js';
import { AppError } from '../lib/errors.js';

// The executor's permission gate must be tested against a tool that actually
// declares a token. Pinning that coverage to whichever real tool happens to
// require one is fragile — `assignments.list_mine` legitimately requires none
// (GET /assignments is authMiddleware-only), and when it changed to null it
// silently took four gate assertions with it. This fixture owns that coverage.
const GATED_TOOL = 'test.requires_staffing_read';
registerTool({
  name: GATED_TOOL,
  description: 'Test fixture: a tool that genuinely requires a permission token.',
  tier: 'READ_ONLY',
  confirm: false,
  interfaceRef: 'none (test fixture)',
  approvalRef: 'none (test fixture)',
  args: z.object({}).strict(),
  permission: 'staffing:read',
  scopeCheck: 'none',
  invoke: async () => [],
  compress: () => ({ summary: 'ok', data: [] }),
  maxResultTokens: 10,
});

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

const WORKER = {
  userId: 'w1',
  role: 'worker',
  permissions: ['staffing:read'],
  scope: null,
};

beforeEach(() => {
  testAuth = null;
  lastAssignmentWhere = null;
  lastAuditRow = null;
});

describe('chatbot tool executor — allow-list', () => {
  it('denies a tool name that is not registered (403, never executed)', async () => {
    testAuth = WORKER;
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.delete_everything', args: {} });

    expect(res.status).toBe(403);
    expect(lastAssignmentWhere).toBeNull(); // service was never reached
  });

  it('denies inherited Object.prototype members used as tool names', async () => {
    testAuth = WORKER;
    for (const name of ['constructor', '__proto__', 'toString', 'valueOf']) {
      const res = await request(makeApp())
        .post('/chatbot/tools/invoke')
        .send({ tool: name, args: {} });
      expect(res.status).toBe(403);
    }
    expect(lastAssignmentWhere).toBeNull();
  });
});

describe('chatbot tool executor — argument validation', () => {
  it('rejects an unexpected argument key rather than ignoring it (strict schema)', async () => {
    testAuth = WORKER;
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: { limit: 5, sneaky: true } });

    expect(res.status).toBe(403);
    expect(lastAssignmentWhere).toBeNull();
  });

  it('rejects an out-of-range argument value', async () => {
    testAuth = WORKER;
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: { limit: 9999 } });

    expect(res.status).toBe(403);
  });

  /**
   * The core invariant. Every one of these keys is an authorization input; a
   * tool call carrying one must never execute, regardless of the value.
   */
  it.each([
    ['worker_id', 'w2'],
    ['workerId', 'w2'],
    ['user_id', 'w2'],
    ['userId', 'w2'],
    ['actor_id', 'w2'],
    ['role', 'admin'],
    ['permissions', ['admin:*']],
    ['scope', { type: 'global' }],
    ['hotel_id', 'h9'],
    ['internalBypass', true],
    ['internal_bypass', true],
  ])('refuses a tool call carrying the authorization argument %s', async (key, value) => {
    testAuth = WORKER;
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: { [key]: value } });

    expect(res.status).toBe(403);
    expect(lastAssignmentWhere).toBeNull();
  });
});

describe('chatbot tool executor — live permission check', () => {
  it('denies a caller lacking the tool permission token', async () => {
    testAuth = { userId: 'w1', role: 'worker', permissions: [], scope: null };
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: GATED_TOOL, args: {} });

    expect(res.status).toBe(403);
  });

  it('allows a caller holding the exact token', async () => {
    testAuth = WORKER;
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: {} });

    expect(res.status).toBe(200);
  });

  it('honours a resource wildcard (staffing:*)', async () => {
    testAuth = { userId: 'w1', role: 'worker', permissions: ['staffing:*'], scope: null };
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: {} });

    expect(res.status).toBe(200);
  });

  it('honours the admin:* bypass', async () => {
    testAuth = { userId: 'admin1', role: 'admin', permissions: ['admin:*'], scope: null };
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: {} });

    expect(res.status).toBe(200);
  });

  it('does NOT honour an unrelated resource wildcard', async () => {
    testAuth = { userId: 'w1', role: 'worker', permissions: ['hr:*'], scope: null };
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: GATED_TOOL, args: {} });

    expect(res.status).toBe(403);
  });

  it('runs a token-less tool for a caller holding no permissions at all', async () => {
    // assignments.list_mine declares permission: null because GET /assignments
    // enforces none. The other four gate steps still run — this asserts the
    // null case is a modelled state, not an accidental bypass.
    testAuth = { userId: 'w1', role: 'worker', permissions: [], scope: null };
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: {} });

    expect(res.status).toBe(200);
    expect(lastAssignmentWhere?.worker_id).toBe('w1'); // still self-scoped
  });
});

describe('chatbot tool executor — self-scoping (RULE-CHAT-09 / REQ-CHAT-013)', () => {
  /**
   * The verification that matters: not just "the response looked right", but
   * that the query the service actually issued was narrowed to the
   * authenticated worker. A 200 with unfiltered rows would be the defect.
   */
  it('narrows a self-scoped caller to their own rows at the query layer', async () => {
    testAuth = WORKER;
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: {} });

    expect(res.status).toBe(200);
    expect(lastAssignmentWhere?.worker_id).toBe('w1');

    // The row COUNT and the query filter are the evidence, not an id.
    // `compressAssignments` stopped returning `id` on 2026-09-10: a raw cuid
    // is of no use to the person asking and is exactly the kind of string a
    // model repeats back as though it meant something. The narrowing is
    // proven by the WHERE above and by getting only the caller's own row.
    const rows = res.body.data.data as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('a2'); // another worker's row
    expect(JSON.stringify(rows)).not.toMatch(/\bid\b/);
  });

  it('a manager with no scope claim resolves to an empty hotel set, not platform-wide', async () => {
    testAuth = {
      userId: 'mgr1',
      role: 'manager',
      permissions: ['staffing:read'],
      scope: null,
    };
    const res = await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: {} });

    expect(res.status).toBe(200);
    // The service's own IDOR fix (assignments/service.ts:262) applies: a
    // scoped manager role with no claim gets `hotel_id: { in: [] }`.
    expect(lastAssignmentWhere?.hotel_id).toEqual({ in: [] });
  });
});

describe('chatbot tool executor — audit', () => {
  it('writes an AI-mediated-path audit row on success', async () => {
    testAuth = WORKER;
    await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: 'assignments.list_mine', args: {} });

    expect(lastAuditRow?.action).toBe('chatbot.tool.execute');
    expect(lastAuditRow?.resource_type).toBe('CHATBOT_TOOL_CALL');
    expect((lastAuditRow?.details as any)?.outcome).toBe('SUCCESS');
  });

  it('writes an audit row on denial too, carrying the denial code', async () => {
    testAuth = { userId: 'w1', role: 'worker', permissions: [], scope: null };
    await request(makeApp())
      .post('/chatbot/tools/invoke')
      .send({ tool: GATED_TOOL, args: {} });

    expect((lastAuditRow?.details as any)?.outcome).toBe('DENIED');
    expect((lastAuditRow?.details as any)?.denial_code).toBe('MISSING_PERMISSION');
  });
});

describe('chatbot tool manifest', () => {
  it('omits a tool whose token the caller does not hold', async () => {
    testAuth = { userId: 'w1', role: 'worker', permissions: [], scope: null };
    const res = await request(makeApp()).get('/chatbot/tools');

    expect(res.status).toBe(200);
    const names = res.body.data.map((t: { name: string }) => t.name);
    expect(names).not.toContain(GATED_TOOL);
    // ...but a token-less tool stays visible, since nothing gates it.
    expect(names).toContain('assignments.list_mine');
  });

  it('lists the tool once the caller holds its token', async () => {
    testAuth = WORKER;
    const res = await request(makeApp()).get('/chatbot/tools');

    expect(res.status).toBe(200);
    expect(res.body.data.map((t: { name: string }) => t.name)).toContain('assignments.list_mine');
  });

  /**
   * THE MANIFEST AND THE EXECUTOR MUST AGREE, for every role and every tool.
   *
   * `listAvailableTools` once carried its own copy of the permission logic --
   * a third one, alongside the executor's and the L1 router's. All three were
   * identical when written, which is exactly why the drift was invisible: the
   * copy only became wrong when `anyOf` was added, and it would then have
   * hidden the two HR tools from every caller while the executor ran them
   * happily. That reads to a user as "the assistant can't do this", with
   * nothing failing anywhere.
   *
   * Asserting agreement rather than any particular answer means this keeps
   * holding whatever the permission model grows into next.
   */
  it.each(Object.keys(ROLE_PERMISSIONS))(
    'shows role %s exactly the tools the executor would let it run',
    async (role) => {
      const permissions = ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS] ?? [];
      testAuth = { userId: 'u1', role: role.toLowerCase(), permissions, scope: null };

      const res = await request(makeApp()).get('/chatbot/tools');
      expect(res.status).toBe(200);

      const listed = (res.body.data as Array<{ name: string }>).map((t) => t.name).sort();
      // The branded ActorContext the executor takes; the route builds the
      // same thing from req.auth. Cast because the brand is deliberately
      // unforgeable outside the module that mints it.
      const actor = { userId: 'u1', role: role.toLowerCase(), permissions, scope: null } as unknown as Parameters<typeof actorHasPermission>[0];
      const permitted = listTools().filter(
        (t) => t.permission === null || actorHasPermission(actor, t.permission)
      );
      // `audience` (2026-12-09) may only NARROW what is offered: the manifest
      // is the permitted set minus tools aimed at other roles, never more.
      const expected = permitted
        .filter((t) => offeredTo(t, role))
        .map((t) => t.name)
        .sort();

      expect({ role, listed }).toEqual({ role, listed: expected });
      const permittedNames = new Set(permitted.map((t) => t.name));
      expect(listed.filter((name) => !permittedNames.has(name))).toEqual([]);
    }
  );
});

/**
 * WHO IS OFFERED WHAT (2026-12-09). Managers hold the tokens behind a
 * housekeeper's own-shift tools, and the model picked "log a cleaned room"
 * and "complete my shift" while an admin was planning a hotel. These pin the
 * narrowing to the exact tools, by name, for the real roles.
 */
describe('tool audience', () => {
  const SHIFT_ONLY = [
    'assignments.complete_my_shift',
    'assignments.list_mine',
    'job_requests.accept',
    'job_requests.list_open',
    'rooms.fix_my_room',
    'rooms.log_cleaned',
  ];

  it.each(['manager', 'regional_manager', 'admin'])('does not offer %s the shift-only tools', (role) => {
    const offered = listTools().filter((t) => offeredTo(t, role)).map((t) => t.name);
    expect(offered.filter((n) => SHIFT_ONLY.includes(n))).toEqual([]);
  });

  it('still offers them to the people who work the shifts', () => {
    for (const role of ['worker', 'checker']) {
      const offered = listTools().filter((t) => offeredTo(t, role)).map((t) => t.name);
      for (const name of SHIFT_ONLY.filter((n) => !(role === 'checker' && n.startsWith('rooms.')))) {
        expect({ role, name, offered: offered.includes(name) }).toEqual({ role, name, offered: true });
      }
    }
  });

  it('does not offer the personal data export to workers or checkers (removed from their apps)', () => {
    const tool = listTools().find((t) => t.name === 'reports.export_my_data')!;
    expect(offeredTo(tool, 'worker')).toBe(false);
    expect(offeredTo(tool, 'checker')).toBe(false);
    expect(offeredTo(tool, 'manager')).toBe(true);
  });
});

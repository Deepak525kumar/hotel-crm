import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * APPLE-R1 from the 2026-12-20 full-traversal audit: "Forgot password" on the
 * App Review demo account (manager@demo.com) queued a real email to
 * demo.com, which is a domain somebody else owns, and Resend bills every send.
 * The seeded demo tenant's *.invalid addresses can never deliver and are
 * billed as attempts too. Owner decision D12: never email either.
 *
 * Drives the symptom as reported: the real password-reset producer enqueues,
 * then the Platform Worker's own dispatch delivers that one row through the
 * real EmailTransportHandler, with a recording provider in place of Resend.
 * Only the rows this test created are touched (runOnce() would claim every
 * pending row in a shared dev database).
 *
 * Real Postgres, fictional tagged data, deleted afterwards. Nothing is sent.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { OutboxStatus, OutboxTransport, type OutboxEvent } from '@prisma/client';
import { loadEnv } from '../config/env.js';
import { getPrisma } from '../lib/db.js';
import { authService } from '../modules/auth/service.js';
import { OutboxWorker } from '../modules/notifications/outbox-worker.js';
import { OutboxRepository } from '../modules/notifications/outbox-repository.js';
import {
  EmailTransportHandler,
  TransportRegistry,
  parseSuppressedDomains,
  suppressedDomainFor,
} from '../modules/notifications/outbox-transport.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `sup${Date.now()}`;
const sent: { to: string }[] = [];
const provider = { send: async (input: { to: string }) => void sent.push({ to: input.to }) };
const userIds: string[] = [];

const worker = new OutboxWorker(
  new OutboxRepository(p),
  new TransportRegistry().register(new EmailTransportHandler(p, provider, 'noreply@example.com', parseSuppressedDomains(undefined))),
  {} as never,
  { claimBatchSize: 10, backoffScheduleMs: [1000] } as never
);

/** Request a reset as the user would, then deliver exactly that one EMAIL row. */
async function resetAndDeliver(email: string): Promise<OutboxEvent> {
  const user = await p.user.create({ data: { email, password_hash: 'x', first_name: 'Fictional', last_name: 'User', role: 'WORKER' } });
  userIds.push(user.id);
  await authService.requestPasswordReset({ email });
  const notification = await p.notification.findFirstOrThrow({ where: { user_id: user.id } });
  const row = await p.outboxEvent.findFirstOrThrow({
    where: { aggregate_id: notification.id, transport: OutboxTransport.EMAIL },
  });
  // The claim step's own transition, applied to this row only.
  const claimed = await p.outboxEvent.update({ where: { id: row.id }, data: { status: OutboxStatus.PROCESSING } });
  await (worker as unknown as { dispatch(r: OutboxEvent): Promise<void> }).dispatch(claimed);
  return p.outboxEvent.findUniqueOrThrow({ where: { id: row.id } });
}

beforeAll(() => {
  loadEnv();
});

afterAll(async () => {
  const notes = await p.notification.findMany({ where: { user_id: { in: userIds } }, select: { id: true } });
  await p.outboxEvent.deleteMany({ where: { aggregate_id: { in: notes.map((n) => n.id) } } });
  await p.notification.deleteMany({ where: { user_id: { in: userIds } } });
  await p.auditLog.deleteMany({ where: { OR: [{ actor_id: { in: userIds } }, { resource_id: { in: userIds } }] } });
  await p.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('suppressed email domains (D12)', () => {
  it('a reset for a demo.com account is closed as SUPPRESSED and never reaches the provider', async () => {
    const before = sent.length;
    const row = await resetAndDeliver(`${tag}-mgr@demo.com`);
    expect(sent.length).toBe(before);
    expect(row.status).toBe(OutboxStatus.DELIVERED);
    expect(row.last_error).toBe('SUPPRESSED: domain demo.com');
  });

  it('a reset for a seeded *.invalid account is suppressed too', async () => {
    const before = sent.length;
    const row = await resetAndDeliver(`${tag}-w@demo-20261220.invalid`);
    expect(sent.length).toBe(before);
    expect(row.last_error).toBe('SUPPRESSED: domain *.invalid');
  });

  it('an ordinary address is still sent, with no note on the row', async () => {
    const row = await resetAndDeliver(`${tag}-ok@example.com`);
    expect(sent.map((s) => s.to)).toContain(`${tag}-ok@example.com`);
    expect(row.status).toBe(OutboxStatus.DELIVERED);
    expect(row.last_error).toBeNull();
  });
});

describe('suppressedDomainFor', () => {
  const defaults = parseSuppressedDomains(undefined);

  it('matches the defaults case-insensitively, subdomains only for wildcard entries', () => {
    expect(suppressedDomainFor('Manager@DEMO.com', defaults)).toBe('demo.com');
    expect(suppressedDomainFor('a@x.y.invalid', defaults)).toBe('*.invalid');
    expect(suppressedDomainFor('a@mail.demo.com', defaults)).toBeNull();
    expect(suppressedDomainFor('a@notdemo.com', defaults)).toBeNull();
    expect(suppressedDomainFor('a@invalid.example.com', defaults)).toBeNull();
  });

  it('an explicit empty setting turns suppression off; unset keeps the default', () => {
    expect(parseSuppressedDomains('')).toEqual([]);
    expect(parseSuppressedDomains(undefined)).toEqual(['demo.com', '*.invalid']);
    expect(parseSuppressedDomains(' Example.org , *.test ')).toEqual(['example.org', '*.test']);
  });
});

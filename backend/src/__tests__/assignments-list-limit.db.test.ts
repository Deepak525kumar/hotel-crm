import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * GET /assignments honours `limit` (2026-12-16), against a REAL Postgres.
 *
 * Reported: a worker placed on the calendar every day for eight weeks saw no
 * shift before 22 January in the app. All three apps call
 * `api.assignments.list({ limit: 100 })`, but the route only read `per_page`,
 * zod dropped `limit` as an unknown key, and the list fell back to 20 rows,
 * newest-placed first. Driven through the real controller with the query the
 * apps send, so the test fails exactly where the report did.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import type { Request, Response, NextFunction } from 'express';
import { getPrisma } from '../lib/db.js';
import { listAssignments } from '../modules/assignments/controller.js';

jest.setTimeout(60_000);
const p = getPrisma();
const tag = `all${Date.now()}`;
const DAYS = 30;
let workerId = '';
let hotelId = '';

beforeAll(async () => {
  const [w, m] = await Promise.all([
    p.user.create({ data: { email: `${tag}-w@example.invalid`, password_hash: 'x', first_name: 'Ada', last_name: 'Beispiel', role: 'WORKER' as never } }),
    p.user.create({ data: { email: `${tag}-m@example.invalid`, password_hash: 'x', first_name: 'Alma', last_name: 'Beispiel', role: 'ADMIN' as never } }),
  ]);
  workerId = w.id;
  const h = await p.hotel.create({ data: { name: `${tag} Seeblick`, city: 'Berlin', address: 'Probeweg 1' } });
  hotelId = h.id;
  const start = Date.UTC(2030, 0, 1);
  await p.workerAssignment.createMany({
    data: Array.from({ length: DAYS }, (_, i) => ({
      worker_id: workerId, hotel_id: hotelId, assigned_by_id: m.id,
      day: new Date(start + i * 86_400_000), status: 'CONFIRMED' as never,
    })),
  });
});

afterAll(async () => {
  await p.workerAssignment.deleteMany({ where: { worker_id: workerId } });
  await p.hotel.deleteMany({ where: { id: hotelId } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

async function list(query: Record<string, string>) {
  let body: any = null;
  let error: unknown = null;
  const res = {
    status() { return this; },
    json(b: unknown) { body = b; return this; },
    setHeader() { return this; },
  } as unknown as Response;
  const req = { query, auth: { userId: workerId, role: 'worker', scope: null } } as unknown as Request;
  await listAssignments(req, res, ((e: unknown) => { error = e; }) as NextFunction);
  if (error) throw error;
  return body.data as Array<{ day: string }>;
}

describe('GET /assignments page size', () => {
  it('returns every shift when the app asks with limit=100', async () => {
    const rows = await list({ limit: '100' });
    expect(rows).toHaveLength(DAYS);
    const days = rows.map((r) => String(r.day).slice(0, 10)).sort();
    expect(days[0]).toBe('2030-01-01');
    expect(days[DAYS - 1]).toBe('2030-01-30');
  });

  it('still defaults to 20 when no size is sent', async () => {
    expect(await list({})).toHaveLength(20);
  });

  it('lets per_page win when both are sent', async () => {
    expect(await list({ limit: '100', per_page: '5' })).toHaveLength(5);
  });
});

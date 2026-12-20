import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import type { Request, Response, NextFunction } from 'express';

/**
 * Full-traversal audit, 2026-12-20, all seen live on production:
 *
 *  - a checker employed in one group read ANOTHER group's hotel directory,
 *    hotel blocklist and leaderboard (every worker's name and score), because
 *    checkHotelAccess() waves checkers through and nothing downstream
 *    narrowed them;
 *  - a worker read their hotel's blocklist (who is banned and why), because
 *    the GET was permission-only and WORKER holds `employees:read`;
 *  - a hotel manager got the customer group's billing_info.
 *
 * Owner decisions: D5 (workers never see the blocklist), D22 (a checker sees
 * their employment group plus the hotels they are rostered at today), D8
 * (billing_info: admin and regional manager only).
 *
 * Real routers, real permission middleware, real Postgres. Only the token
 * check is replaced, with permissions taken from the REAL ROLE_PERMISSIONS.
 * Fictional tagged data, deleted afterwards.
 */

type TestAuth = { userId: string; email: string; role: string; permissions: string[]; scope: unknown };
let testAuth: TestAuth | null = null;

jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../middleware/auth.js', () => ({
  authMiddleware: (req: Request, _res: Response, next: NextFunction) => {
    (req as unknown as { auth: TestAuth | null }).auth = testAuth;
    (req as unknown as { requestId: string }).requestId = 'req_test';
    next();
  },
}));

import express from 'express';
import request from 'supertest';
import { loadEnv } from '../config/env.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { getPrisma } from '../lib/db.js';
import { AppError } from '../lib/errors.js';
import { todayInCalendarTimezone } from '../lib/utils.js';
import employeeRouter from '../modules/employee-management/routes.js';
import qualityRouter from '../modules/quality/routes.js';
import crmRouter from '../modules/crm/routes.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `cgs${Date.now()}`;
const ids = {
  gN: '', gS: '', hN1: '', hN2: '', hS: '',
  manager: '', rm: '', admin: '', checker: '', worker: '', workerRecord: '', colleague: '',
};

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/employees', employeeRouter);
  app.use('/quality', qualityRouter);
  app.use('/crm', crmRouter);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof AppError ? err.statusCode : 500;
    res.status(status).json({ error: err.name, message: err.message });
  });
  return app;
}
const app = makeApp();

function as(role: string, userId: string, scope: unknown = null): void {
  testAuth = { userId, email: `${tag}-${role}@example.invalid`, role, permissions: [...(ROLE_PERMISSIONS[role.toUpperCase()] ?? [])], scope };
}

async function user(suffix: string, role: 'MANAGER' | 'REGIONAL_MANAGER' | 'ADMIN' | 'CHECKER' | 'WORKER') {
  return (
    await p.user.create({
      data: { email: `${tag}-${suffix}@example.invalid`, password_hash: 'x', first_name: 'Fictional', last_name: suffix, role },
    })
  ).id;
}

beforeAll(async () => {
  loadEnv();
  ids.gN = (await p.hotelGroup.create({ data: { name: `${tag} Nord`, billing_info: 'fictional invoicing details' } })).id;
  ids.gS = (await p.hotelGroup.create({ data: { name: `${tag} Sued` } })).id;
  const hotel = async (n: string, g: string) =>
    (await p.hotel.create({ data: { name: `${tag} ${n}`, city: 'Berlin', address: 'Teststr. 1', hotel_group_id: g } })).id;
  ids.hN1 = await hotel('N1', ids.gN);
  ids.hN2 = await hotel('N2', ids.gN);
  ids.hS = await hotel('S', ids.gS);

  ids.manager = await user('m', 'MANAGER');
  ids.rm = await user('rm', 'REGIONAL_MANAGER');
  ids.admin = await user('a', 'ADMIN');
  ids.checker = await user('c', 'CHECKER');
  ids.worker = await user('w', 'WORKER');
  ids.colleague = await user('w2', 'WORKER');

  const record = (userId: string, n: number, groupId: string) =>
    p.employmentRecord.create({
      data: {
        user_id: userId, employee_id: `${tag.toUpperCase()}-${n}`, job_title: 'Fictional',
        start_date: new Date('2026-01-01'), status: 'ACTIVE', employment_type: 'FULL_TIME', skills: [], hotel_group_id: groupId,
      },
    });
  await record(ids.checker, 1, ids.gS); // the checker works for Süd
  ids.workerRecord = (await record(ids.worker, 2, ids.gN)).id; // the worker for Nord
  // A Nord colleague who is NOT blocked anywhere, so the roster check admits
  // them to N1 and only the role gate can refuse. (The blocked worker would be
  // refused by the roster check alone and prove nothing.)
  await record(ids.colleague, 3, ids.gN);

  await p.workerOverallRating.create({ data: { worker_id: ids.worker, average_score: 4.2 } });
  await p.employeeBlocklistEntry.create({
    data: { hotel_id: ids.hN1, employment_record_id: ids.workerRecord, reason: 'fictional reason', created_by_id: ids.manager },
  });

  // The checker is borrowed by Nord today, at N2 only. A CANCELLED shift at N1
  // the same day must not open N1.
  const today = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
  const shift = async (hotelId: string, status: 'CONFIRMED' | 'CANCELLED') => {
    const a = await p.workerAssignment.create({
      data: { worker_id: ids.checker, hotel_id: hotelId, assigned_by_id: ids.manager, status, day: today },
    });
    await p.calendarEntry.create({
      data: { assignment_id: a.id, worker_id: ids.checker, hotel_id: hotelId, day: today, placed_by_id: ids.manager },
    });
  };
  await shift(ids.hN2, 'CONFIRMED');
  await shift(ids.hN1, 'CANCELLED');
});

afterAll(async () => {
  const users = [ids.manager, ids.rm, ids.admin, ids.checker, ids.worker, ids.colleague].filter(Boolean);
  await p.auditLog.deleteMany({ where: { actor_id: { in: users } } });
  await p.calendarEntry.deleteMany({ where: { worker_id: ids.checker } });
  await p.workerAssignment.deleteMany({ where: { worker_id: ids.checker } });
  await p.employeeBlocklistEntry.deleteMany({ where: { hotel_id: { in: [ids.hN1, ids.hN2, ids.hS] } } });
  await p.workerOverallRating.deleteMany({ where: { worker_id: { in: users } } });
  await p.employmentRecord.deleteMany({ where: { user_id: { in: users } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
  await p.hotel.deleteMany({ where: { id: { in: [ids.hN1, ids.hN2, ids.hS] } } });
  await p.hotelGroup.deleteMany({ where: { id: { in: [ids.gN, ids.gS] } } });
});

describe('checker: employment group plus today\'s rostered hotels (D22)', () => {
  it('is refused another group\'s leaderboard, and the refused board would have named the worker', async () => {
    as('checker', ids.checker);
    expect((await request(app).get(`/quality/leaderboard/by-hotel/${ids.hN1}`)).status).toBe(403);

    // What the checker was being shown before: the same board, as Nord's RM.
    as('regional_manager', ids.rm, { type: 'hotel_group', hotel_group_id: ids.gN });
    const rmView = await request(app).get(`/quality/leaderboard/by-hotel/${ids.hN1}`);
    expect(rmView.status).toBe(200);
    expect(JSON.stringify(rmView.body)).toContain(ids.worker);
  });

  it('still reads its own group, and the hotel it is rostered at today', async () => {
    as('checker', ids.checker);
    expect((await request(app).get(`/quality/leaderboard/by-hotel/${ids.hS}`)).status).toBe(200);
    expect((await request(app).get(`/quality/leaderboard/by-hotel/${ids.hN2}`)).status).toBe(200);
  });

  it('is refused another group\'s blocklist, but reads its own', async () => {
    as('checker', ids.checker);
    const other = await request(app).get(`/employees/hotels/${ids.hN1}/blocklist`);
    expect(other.status).toBe(403);
    expect(JSON.stringify(other.body)).not.toContain('fictional reason');
    expect((await request(app).get(`/employees/hotels/${ids.hS}/blocklist`)).status).toBe(200);
  });

  it('lists only its own group and today\'s rostered hotel; a cancelled shift opens nothing', async () => {
    as('checker', ids.checker);
    const res = await request(app).get('/crm/hotels?limit=100');
    expect(res.status).toBe(200);
    const seen = (res.body.data as { id: string }[]).map((h) => h.id);
    expect(seen).toEqual(expect.arrayContaining([ids.hS, ids.hN2]));
    expect(seen).not.toContain(ids.hN1);
  });

  it('is refused another group\'s hotel detail', async () => {
    as('checker', ids.checker);
    expect((await request(app).get(`/crm/hotels/${ids.hN1}`)).status).toBe(403);
    expect((await request(app).get(`/crm/hotels/${ids.hS}`)).status).toBe(200);
  });
});

describe('workers never see the blocklist (D5)', () => {
  it('refuses a worker at their own group\'s hotel', async () => {
    as('worker', ids.colleague);
    const res = await request(app).get(`/employees/hotels/${ids.hN1}/blocklist`);
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).not.toContain('fictional reason');
  });

  it('still serves the hotel\'s manager', async () => {
    as('manager', ids.manager, { type: 'hotel', hotel_id: ids.hN1 });
    const res = await request(app).get(`/employees/hotels/${ids.hN1}/blocklist`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).toContain('fictional reason');
  });
});

describe('billing_info: admin and regional manager only (D8)', () => {
  const groupRead = async () => {
    const one = await request(app).get(`/crm/hotel-groups/${ids.gN}`);
    const list = await request(app).get('/crm/hotel-groups?limit=100');
    const listed = (list.body.data as { id: string; billing_info?: string }[]).find((g) => g.id === ids.gN);
    return { one, listed };
  };

  it('is absent for the group\'s hotel manager, on both the list and the detail', async () => {
    as('manager', ids.manager, { type: 'hotel', hotel_id: ids.hN1 });
    const { one, listed } = await groupRead();
    expect(one.status).toBe(200);
    expect(one.body.data).not.toHaveProperty('billing_info');
    expect(listed).toBeDefined();
    expect(listed).not.toHaveProperty('billing_info');
  });

  it('is present for the group\'s regional manager and for an admin', async () => {
    as('regional_manager', ids.rm, { type: 'hotel_group', hotel_group_id: ids.gN });
    let r = await groupRead();
    expect(r.one.body.data.billing_info).toBe('fictional invoicing details');
    expect(r.listed?.billing_info).toBe('fictional invoicing details');

    as('admin', ids.admin, { type: 'global' });
    r = await groupRead();
    expect(r.one.body.data.billing_info).toBe('fictional invoicing details');
  });
});

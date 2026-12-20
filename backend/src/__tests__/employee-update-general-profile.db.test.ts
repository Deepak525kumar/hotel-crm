import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * SEC-2, found live on production 2026-12-20 (full-traversal audit): a
 * manager's PATCH /employees/:id (job title) returned the raw
 * EmploymentRecord, konfession and disability_status included. Those two are
 * special-category data that the general profile must never carry
 * (REQ-EMP-007). The write path itself was right; only the return leaked.
 *
 * Real Postgres, fictional tagged data, deleted afterwards.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { loadEnv } from '../config/env.js';
import { getPrisma } from '../lib/db.js';
import { employeeManagementService } from '../modules/employee-management/service.js';
import type { AuthContext } from '../lib/types.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `egp${Date.now()}`;
let groupId = '';
let hotelId = '';
let managerId = '';
let workerId = '';
const employeeId = `${tag.toUpperCase()}-1`;

beforeAll(async () => {
  loadEnv();
  groupId = (await p.hotelGroup.create({ data: { name: `${tag} Group` } })).id;
  hotelId = (await p.hotel.create({ data: { name: `${tag} Hotel`, city: 'Berlin', address: 'Teststr. 1', hotel_group_id: groupId } })).id;
  managerId = (await p.user.create({ data: { email: `${tag}-m@example.invalid`, password_hash: 'x', first_name: 'Mia', last_name: 'Manager', role: 'MANAGER' } })).id;
  workerId = (await p.user.create({ data: { email: `${tag}-w@example.invalid`, password_hash: 'x', first_name: 'Wim', last_name: 'Worker', role: 'WORKER' } })).id;
  await p.employmentRecord.create({
    data: {
      user_id: workerId,
      employee_id: employeeId,
      job_title: 'Housekeeper',
      start_date: new Date('2026-01-01'),
      status: 'ACTIVE',
      employment_type: 'FULL_TIME',
      skills: [],
      hotel_group_id: groupId,
      konfession: 'fictional-k',
      disability_status: 'fictional-d',
    },
  });
});

afterAll(async () => {
  await p.auditLog.deleteMany({ where: { OR: [{ actor_id: { in: [managerId, workerId] } }, { resource_id: employeeId }] } });
  await p.employmentRecord.deleteMany({ where: { employee_id: employeeId } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
  await p.hotel.deleteMany({ where: { id: hotelId } });
  await p.hotelGroup.deleteMany({ where: { id: groupId } });
});

const manager = (): AuthContext => ({
  userId: managerId,
  email: `${tag}-m@example.invalid`,
  role: 'manager',
  permissions: [],
  scope: { type: 'hotel', hotel_id: hotelId } as never,
});

describe('updateEmployee returns the general profile only', () => {
  it('a manager editing the job title gets no special-category fields back, and the row keeps them', async () => {
    const result = (await employeeManagementService.updateEmployee(manager(), employeeId, { job_title: 'Senior Housekeeper' })) as Record<string, unknown>;

    expect(result.job_title).toBe('Senior Housekeeper');
    expect(Object.keys(result)).not.toContain('konfession');
    expect(Object.keys(result)).not.toContain('disability_status');

    const row = await p.employmentRecord.findUnique({ where: { employee_id: employeeId } });
    expect(row?.konfession).toBe('fictional-k');
    expect(row?.disability_status).toBe('fictional-d');
  });

  it('refuses a worker, and the row is unchanged', async () => {
    const worker: AuthContext = { userId: workerId, email: `${tag}-w@example.invalid`, role: 'worker', permissions: [], scope: null };
    await expect(employeeManagementService.updateEmployee(worker, employeeId, { job_title: 'Self-promoted' })).rejects.toThrow();
    const row = await p.employmentRecord.findUnique({ where: { employee_id: employeeId } });
    expect(row?.job_title).toBe('Senior Housekeeper');
  });
});

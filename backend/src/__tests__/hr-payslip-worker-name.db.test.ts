import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * C4, 2026-12-20 full-traversal audit: the manager app's payslip requests
 * listed each request under the worker's raw user id ("cmxv12u7k003l…"),
 * because the list DTO carried no name. The list now carries worker_name,
 * additively, and still only for requests the caller's scope admits.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { getPrisma } from '../lib/db.js';
import { hrService } from '../modules/hr/service.js';
import type { ServiceActor } from '../lib/types.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `psn${Date.now()}`;
let mgrA: ServiceActor;
let mgrB: ServiceActor;
let annaId = '';

beforeAll(async () => {
  const mk = (n: string, role: string) =>
    p.user.create({ data: { email: `${tag}-${n}@example.invalid`, password_hash: 'x', first_name: n, last_name: 'Braun', role: role as never } });
  const [m, o, anna] = await Promise.all([mk('Mona', 'MANAGER'), mk('Otto', 'MANAGER'), mk('Anna', 'WORKER')]);
  annaId = anna.id;
  const [gA, gB] = await Promise.all(['A', 'B'].map((g) => p.hotelGroup.create({ data: { name: `${tag} ${g}` } })));
  const hA = await p.hotel.create({ data: { name: `${tag} Lindenhof`, address: 'a', city: 'Berlin', hotel_group_id: gA!.id, manager_user_id: m.id } });
  const hB = await p.hotel.create({ data: { name: `${tag} Elsewhere`, address: 'b', city: 'Berlin', hotel_group_id: gB!.id, manager_user_id: o.id } });
  await p.employmentRecord.create({
    data: { user_id: anna.id, employee_id: `${tag}-1`, job_title: 'x', start_date: new Date('2026-01-01'), status: 'ACTIVE', hotel_group_id: gA!.id, primary_hotel_id: hA.id, employment_type: 'FULL_TIME' },
  });
  await p.payslipRequest.create({ data: { worker_id: anna.id, period_start: new Date('2026-11-01'), period_end: new Date('2026-11-30') } });
  mgrA = { userId: m.id, role: 'manager', scope: { type: 'hotel', hotel_id: hA.id } } as ServiceActor;
  mgrB = { userId: o.id, role: 'manager', scope: { type: 'hotel', hotel_id: hB.id } } as ServiceActor;
});

afterAll(async () => {
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
  await p.hotel.deleteMany({ where: { name: { startsWith: tag } } });
  await p.hotelGroup.deleteMany({ where: { name: { startsWith: tag } } });
});

describe('payslip request list names the worker (C4)', () => {
  it("a manager in the worker's group sees the worker's name, not only an id", async () => {
    const { data } = await hrService.listPayroll({ worker_id: annaId }, mgrA);
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ worker_id: annaId, worker_name: 'Anna Braun' });
  });

  it('a manager in another group gets neither the request nor the name', async () => {
    const { data } = await hrService.listPayroll({ worker_id: annaId }, mgrB);
    expect(data).toHaveLength(0);
  });
});

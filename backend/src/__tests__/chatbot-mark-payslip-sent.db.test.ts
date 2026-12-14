import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';

/**
 * hr.mark_payslip_sent against the real database (tool audit, 2026-12-14).
 * A 200 here has meant nothing before: every assertion reads the row back.
 */

import type { Request } from 'express';
import { getPrisma } from '../lib/db.js';
import { loadEnv } from '../config/env.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { actorFromRequest, type ActorContext } from '../modules/chatbot/tools/actor.js';
import { markPayslipSent } from '../modules/chatbot/tools/definitions/hr-team.tools.js';

const p = getPrisma();
const tag = `mps${Date.now()}`;
let mgr: ActorContext;
let otherMgr: ActorContext;
let annaId: string;
let rm: ActorContext;
let otherRm: ActorContext;

const managerOf = (userId: string, hotelId: string) =>
  actorFromRequest({
    auth: { userId, role: 'manager', permissions: ROLE_PERMISSIONS.MANAGER ?? [], scope: { type: 'hotel', hotel_id: hotelId } },
  } as unknown as Request);

type Prep = { args?: { worker_name?: string; periods?: string[] }; refused?: { message: string }; options?: string[] };
const prepare = async (args: object, who: ActorContext) => (await markPayslipSent.prepare!(args as never, who)) as Prep;

beforeAll(async () => {
  // Marking a payslip sent queues the worker's push notification, which
  // reads the app's configuration.
  loadEnv();
  const mk = (n: string, role: string) =>
    p.user.create({ data: { email: `${tag}-${n}@example.invalid`, password_hash: 'x', first_name: n, last_name: 'Braun', role: role as never } });
  const [m, o, anna, ben] = await Promise.all([mk('Mona', 'MANAGER'), mk('Otto', 'MANAGER'), mk('Anna', 'WORKER'), mk('Ben', 'WORKER')]);
  const groups = await Promise.all(['A', 'B'].map((g) => p.hotelGroup.create({ data: { name: `${tag} ${g}`, billing_info: 'x' } })));
  const hA = await p.hotel.create({ data: { name: `${tag} Lindenhof`, address: 'a', city: 'Berlin', hotel_group_id: groups[0]!.id, manager_user_id: m.id } });
  const hB = await p.hotel.create({ data: { name: `${tag} Elsewhere`, address: 'b', city: 'Berlin', hotel_group_id: groups[1]!.id, manager_user_id: o.id } });
  let e = 0;
  for (const [u, g, h] of [[m, groups[0]!, hA], [anna, groups[0]!, hA], [ben, groups[0]!, hA], [o, groups[1]!, hB]] as const) {
    await p.employmentRecord.create({
      data: { user_id: u.id, employee_id: `${tag}-${++e}`, job_title: 'x', start_date: new Date('2026-01-01'), status: 'ACTIVE', hotel_group_id: g.id, primary_hotel_id: h.id, employment_type: 'FULL_TIME' },
    });
  }
  await p.payslipRequest.create({ data: { worker_id: anna.id, period_start: new Date('2026-11-01'), period_end: new Date('2026-11-30') } });
  await p.payslipRequest.create({ data: { worker_id: ben.id, period_start: new Date('2026-11-01'), period_end: new Date('2026-11-30') } });
  annaId = anna.id;
  // A regional manager holds a manager's capability at GROUP scope (ADR-030
  // D-5); role gates written for 'manager' alone have dropped RM at ~40 sites.
  const [r1, r2] = await Promise.all([mk('Rita', 'REGIONAL_MANAGER'), mk('Rolf', 'REGIONAL_MANAGER')]);
  const rmOf = (userId: string, groupId: string) =>
    actorFromRequest({
      auth: { userId, role: 'regional_manager', permissions: ROLE_PERMISSIONS.REGIONAL_MANAGER ?? [], scope: { type: 'hotel_group', hotel_group_id: groupId } },
    } as unknown as Request);
  rm = rmOf(r1.id, groups[0]!.id);
  otherRm = rmOf(r2.id, groups[1]!.id);
  mgr = managerOf(m.id, hA.id);
  otherMgr = managerOf(o.id, hB.id);
});

afterAll(async () => {
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
  await p.hotel.deleteMany({ where: { name: { startsWith: tag } } });
  await p.hotelGroup.deleteMany({ where: { name: { startsWith: tag } } });
});

describe('hr.mark_payslip_sent (real database)', () => {
  it('"who is waiting for a payslip?" lists the team and changes nothing', async () => {
    const out = await prepare({}, mgr);
    expect(out.refused?.message).toMatch(/Waiting for a payslip: .*Anna Braun/);
    expect(out.refused?.message).toMatch(/Ben Braun/);
    expect(out.options).toContain('I sent Anna Braun the payslip');
    expect(await p.payslipRequest.count({ where: { worker: { email: { startsWith: tag } }, status: 'FULFILLED' } })).toBe(0);
  });

  it('a manager in another group cannot see or mark them', async () => {
    expect((await prepare({}, otherMgr)).refused?.message).toBe('Nobody on your team is waiting for a payslip.');
    const out = await prepare({ worker_name: 'Anna' }, otherMgr);
    expect(out.args).toBeUndefined();
  });

  it('a regional manager sees their own group only', async () => {
    expect((await prepare({}, rm)).refused?.message).toMatch(/Waiting for a payslip: .*Anna Braun/);
    expect((await prepare({}, otherRm)).refused?.message).toBe('Nobody on your team is waiting for a payslip.');
    expect((await prepare({ worker_name: 'Anna' }, otherRm)).args).toBeUndefined();
  });

  it('confirms the open period, then marks exactly that request sent', async () => {
    const prep = await prepare({ worker_name: 'Anna' }, mgr);
    expect(prep.args).toEqual({ worker_name: 'Anna Braun', periods: ['2026-11-01 to 2026-11-30'] });
    const out = markPayslipSent.compress(await markPayslipSent.invoke(prep.args as never, mgr));
    expect(out.summary).toBe("Marked Anna Braun's payslip as sent. They have been told.");
    const row = await p.payslipRequest.findFirstOrThrow({ where: { worker_id: annaId } });
    expect(row.status).toBe('FULFILLED');
    expect(row.fulfilled_by_id).toBe(mgr.userId);
    // Ben's is untouched.
    expect(await p.payslipRequest.count({ where: { worker: { email: { startsWith: tag } }, status: 'REQUESTED' } })).toBe(1);
  });

  it('a regional manager can mark one sent, and the row records them', async () => {
    const prep = await prepare({ worker_name: 'Ben' }, rm);
    expect(prep.args).toEqual({ worker_name: 'Ben Braun', periods: ['2026-11-01 to 2026-11-30'] });
    await markPayslipSent.invoke(prep.args as never, rm);
    const row = await p.payslipRequest.findFirstOrThrow({ where: { worker: { email: `${tag}-Ben@example.invalid` } } });
    expect(row.status).toBe('FULFILLED');
    expect(row.fulfilled_by_id).toBe(rm.userId);
  });

  it('says so when there is nothing waiting any more', async () => {
    expect((await prepare({ worker_name: 'Anna' }, mgr)).refused?.message).toBe('Anna Braun has no payslip request waiting.');
  });

  it('is offered to managers only, with a permission they really hold', () => {
    expect(markPayslipSent.audience).toEqual(['admin', 'manager', 'regional_manager']);
    for (const role of ['ADMIN', 'MANAGER', 'REGIONAL_MANAGER']) expect(ROLE_PERMISSIONS[role]).toContain('hr:write');
    for (const role of ['WORKER', 'CHECKER']) expect(ROLE_PERMISSIONS[role]).not.toContain('hr:write');
  });
});

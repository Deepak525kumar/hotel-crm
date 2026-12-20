import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * SEC-1 / SR-1 from the 2026-12-20 full-traversal audit: a regional manager
 * could change a hotel manager's sign-in email, while updateUser forbids a
 * non-admin to touch a manager at all. Owner decision D7: that is ALLOWED, in
 * the RM's own group. What this pins:
 *
 *  - RM -> a manager of a hotel in their group: allowed, even when the manager
 *    has no EmploymentRecord (managers hang off Hotel.manager_user_id, and the
 *    worker-grain scope check alone refused them);
 *  - RM -> a manager in ANOTHER group: refused, row unchanged;
 *  - RM -> another regional manager: refused, row unchanged.
 *
 * Real Postgres, fictional tagged data on .invalid addresses, deleted
 * afterwards (including the notification rows the change enqueues; nothing
 * is sent from a test).
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { loadEnv } from '../config/env.js';
import { getPrisma } from '../lib/db.js';
import { userService } from '../modules/users/service.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `uec${Date.now()}`;
const ids = { gN: '', gS: '', hN: '', hS: '', rmN: '', rmS: '', mgrN: '', mgrS: '' };
const mail = (s: string) => `${tag}-${s}@example.invalid`;
const rmScope = () => ({ type: 'hotel_group' as const, hotel_group_id: ids.gN });

beforeAll(async () => {
  loadEnv();
  const user = async (s: string, role: 'MANAGER' | 'REGIONAL_MANAGER') =>
    (await p.user.create({ data: { email: mail(s), password_hash: 'x', first_name: 'Fictional', last_name: s, role } })).id;
  ids.rmN = await user('rmn', 'REGIONAL_MANAGER');
  ids.rmS = await user('rms', 'REGIONAL_MANAGER');
  ids.mgrN = await user('mgrn', 'MANAGER');
  ids.mgrS = await user('mgrs', 'MANAGER');
  ids.gN = (await p.hotelGroup.create({ data: { name: `${tag} Nord`, regional_manager_user_id: ids.rmN } })).id;
  ids.gS = (await p.hotelGroup.create({ data: { name: `${tag} Sued`, regional_manager_user_id: ids.rmS } })).id;
  const hotel = async (n: string, g: string, m: string) =>
    (await p.hotel.create({ data: { name: `${tag} ${n}`, city: 'Berlin', address: 'Teststr. 1', hotel_group_id: g, manager_user_id: m } })).id;
  ids.hN = await hotel('N', ids.gN, ids.mgrN);
  ids.hS = await hotel('S', ids.gS, ids.mgrS);
  // Süd's RM still holds an employment record in Nord (promoted from staff
  // there). Without the role rule, the worker-grain group check would admit
  // Nord's RM to re-point this account.
  await p.employmentRecord.create({
    data: {
      user_id: ids.rmS, employee_id: `${tag.toUpperCase()}-1`, job_title: 'Fictional', start_date: new Date('2026-01-01'),
      status: 'ACTIVE', employment_type: 'FULL_TIME', skills: [], hotel_group_id: ids.gN,
    },
  });
});

afterAll(async () => {
  const users = Object.entries(ids).filter(([k]) => k.startsWith('rm') || k.startsWith('mgr')).map(([, v]) => v).filter(Boolean);
  const notes = await p.notification.findMany({ where: { user_id: { in: users } }, select: { id: true } });
  await p.outboxEvent.deleteMany({ where: { aggregate_id: { in: notes.map((n) => n.id) } } });
  await p.notification.deleteMany({ where: { user_id: { in: users } } });
  await p.auditLog.deleteMany({ where: { actor_id: { in: users } } });
  await p.employmentRecord.deleteMany({ where: { user_id: { in: users } } });
  await p.hotel.deleteMany({ where: { id: { in: [ids.hN, ids.hS] } } });
  await p.hotelGroup.deleteMany({ where: { id: { in: [ids.gN, ids.gS] } } });
  await p.user.deleteMany({ where: { id: { in: users } } });
});

describe('regional manager changing a sign-in email (D7)', () => {
  it('changes the email of a manager in their own group who has no employment record', async () => {
    expect(await p.employmentRecord.findUnique({ where: { user_id: ids.mgrN } })).toBeNull();
    await userService.updateUserEmail(ids.mgrN, { email: mail('mgrn-new') }, ids.rmN, 'regional_manager', rmScope());
    expect((await p.user.findUnique({ where: { id: ids.mgrN } }))?.email).toBe(mail('mgrn-new'));
  });

  it('is refused for a manager in another group, and the row is unchanged', async () => {
    await expect(
      userService.updateUserEmail(ids.mgrS, { email: mail('mgrs-new') }, ids.rmN, 'regional_manager', rmScope())
    ).rejects.toMatchObject({ name: 'ForbiddenError' });
    expect((await p.user.findUnique({ where: { id: ids.mgrS } }))?.email).toBe(mail('mgrs'));
  });

  it('is refused for another regional manager, and the row is unchanged', async () => {
    await expect(
      userService.updateUserEmail(ids.rmS, { email: mail('rms-new') }, ids.rmN, 'regional_manager', rmScope())
    ).rejects.toMatchObject({ name: 'ForbiddenError' });
    expect((await p.user.findUnique({ where: { id: ids.rmS } }))?.email).toBe(mail('rms'));
  });
});

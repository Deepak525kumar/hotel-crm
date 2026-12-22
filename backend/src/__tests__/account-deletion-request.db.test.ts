import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * A3 -- account deletion from inside the app (App Store 5.1.1(v); owner D2 +
 * D21, 2026-12-20). Real Postgres, through the services the routes call.
 *
 * The rules: anyone may file for their OWN account only; filing deactivates
 * the account and revokes every session at once; the person's manager or
 * regional manager (or an admin) completes it with the existing soft-delete,
 * re-checked for target role and group scope. Fictional data only.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import bcrypt from 'bcrypt';
import { getPrisma } from '../lib/db.js';
import { deletionRequestService } from '../modules/users/deletion-requests.js';
import { authService } from '../modules/auth/service.js';
import type { AuthContext } from '../lib/types.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `adr${Date.now()}`;
const PASSWORD = 'Fictional-Passw0rd!';
const ids: Record<string, string> = {};
const actor = (key: string, role: string, scope: AuthContext['scope']): AuthContext => ({ userId: ids[key]!, email: '', role, permissions: [], scope });

beforeAll(async () => {
  const hash = await bcrypt.hash(PASSWORD, 4);
  const mk = async (key: string, role: string) => {
    const u = await p.user.create({ data: { email: `${tag}-${key}@example.invalid`, password_hash: hash, first_name: key, last_name: 'Beispiel', role: role as never } });
    ids[key] = u.id;
  };
  await Promise.all([
    mk('ada', 'WORKER'), mk('bea', 'WORKER'), mk('carl', 'WORKER'), mk('mona', 'MANAGER'), mk('otto', 'MANAGER'),
    mk('mia', 'MANAGER'), mk('rita', 'REGIONAL_MANAGER'), mk('admin', 'ADMIN'),
  ]);
  const [nord, sued] = await Promise.all(['Nord', 'Sued'].map((g) => p.hotelGroup.create({ data: { name: `${tag} ${g}` } })));
  ids.nord = nord!.id;
  ids.sued = sued!.id;
  ids.hNord = (await p.hotel.create({ data: { name: `${tag} Lindenhof`, address: 'a', city: 'Hamburg', hotel_group_id: ids.nord, manager_user_id: ids.mona } })).id;
  ids.hSued = (await p.hotel.create({ data: { name: `${tag} Alpenblick`, address: 'b', city: 'München', hotel_group_id: ids.sued, manager_user_id: ids.otto } })).id;
  let n = 0;
  const employ = (key: string, group: string, hotel: string) =>
    p.employmentRecord.create({
      data: {
        user_id: ids[key]!, employee_id: `${tag}-${n++}`, job_title: 'Staff', start_date: new Date('2026-01-01'), status: 'ACTIVE',
        hotel_group_id: ids[group], primary_hotel_id: ids[hotel], employment_type: 'FULL_TIME',
      },
    });
  await employ('ada', 'nord', 'hNord');
  await employ('bea', 'nord', 'hNord');
  await employ('carl', 'nord', 'hNord');
  await employ('mia', 'nord', 'hNord');
});

afterAll(async () => {
  const users = Object.entries(ids).filter(([k]) => !['nord', 'sued', 'hNord', 'hSued'].includes(k)).map(([, v]) => v);
  await p.accountDeletionRequest.deleteMany({ where: { user_id: { in: users } } });
  await p.employmentRecord.deleteMany({ where: { user_id: { in: users } } });
  await p.hotel.deleteMany({ where: { id: { in: [ids.hNord!, ids.hSued!] } } });
  await p.hotelGroup.deleteMany({ where: { id: { in: [ids.nord!, ids.sued!] } } });
  await p.auditLog.deleteMany({ where: { actor_id: { in: users } } });
  await p.user.deleteMany({ where: { id: { in: users } } });
});

const mona = () => actor('mona', 'manager', { type: 'hotel', hotel_id: ids.hNord! });
const otto = () => actor('otto', 'manager', { type: 'hotel', hotel_id: ids.hSued! });
const rita = () => actor('rita', 'regional_manager', { type: 'hotel_group', hotel_group_id: ids.nord! });

describe('filing a deletion request', () => {
  it('deactivates the account at once, revokes sessions, and the person can no longer sign in', async () => {
    const before = await p.user.findUniqueOrThrow({ where: { id: ids.ada! } });
    const dto = await deletionRequestService.requestOwnDeletion(actor('ada', 'worker', null), 'leaving', undefined);
    expect(dto.status).toBe('REQUESTED');

    const after = await p.user.findUniqueOrThrow({ where: { id: ids.ada! } });
    expect(after.is_active).toBe(false);
    expect(after.token_generation).toBe(before.token_generation + 1);
    expect(after.deleted_at).toBeNull();
    const rows = await p.accountDeletionRequest.findMany({ where: { user_id: ids.ada! } });
    expect(rows).toHaveLength(1);
    await expect(authService.login({ email: `${tag}-ada@example.invalid`, password: PASSWORD } as never)).rejects.toThrow();
  });

  it('a second tap does not file twice', async () => {
    await deletionRequestService.requestOwnDeletion(actor('ada', 'worker', null), undefined, undefined);
    expect(await p.accountDeletionRequest.count({ where: { user_id: ids.ada!, status: 'REQUESTED' } })).toBe(1);
  });

  it('always files for the caller: there is no way to name another user', async () => {
    // The service takes no target id at all; the controller strips unknown
    // body fields. Filing as Carl touches Carl only.
    await deletionRequestService.requestOwnDeletion(actor('carl', 'worker', null), undefined, undefined);
    expect(await p.accountDeletionRequest.count({ where: { user_id: ids.bea! } })).toBe(0);
    expect((await p.user.findUniqueOrThrow({ where: { id: ids.bea! } })).is_active).toBe(true);
  });
});

describe('completing a deletion request', () => {
  it('a manager outside the group is refused, and does not even see it', async () => {
    const req = await p.accountDeletionRequest.findFirstOrThrow({ where: { user_id: ids.ada! } });
    expect((await deletionRequestService.listOpen(otto())).map((r) => r.id)).not.toContain(req.id);
    await expect(deletionRequestService.complete(otto(), req.id)).rejects.toThrow(/cannot complete/);
    expect((await p.user.findUniqueOrThrow({ where: { id: ids.ada! } })).deleted_at).toBeNull();
  });

  it("the person's own manager sees it and completes it with the soft-delete", async () => {
    const req = await p.accountDeletionRequest.findFirstOrThrow({ where: { user_id: ids.ada! } });
    expect((await deletionRequestService.listOpen(mona())).map((r) => r.id)).toContain(req.id);
    const done = await deletionRequestService.complete(mona(), req.id);
    expect(done.status).toBe('COMPLETED');

    const user = await p.user.findUniqueOrThrow({ where: { id: ids.ada! } });
    expect(user.deleted_at).not.toBeNull();
    const record = await p.employmentRecord.findUniqueOrThrow({ where: { user_id: ids.ada! } });
    expect(record.status).toBe('DELETED');
    const row = await p.accountDeletionRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(row.completed_by_id).toBe(ids.mona);
  });

  it("a manager cannot complete another manager's request; that manager's RM can", async () => {
    const dto = await deletionRequestService.requestOwnDeletion(actor('mia', 'manager', { type: 'hotel', hotel_id: ids.hNord! }), undefined, undefined);
    await expect(deletionRequestService.complete(mona(), dto.id)).rejects.toThrow(/cannot complete/);
    expect((await deletionRequestService.listOpen(mona())).map((r) => r.id)).not.toContain(dto.id);

    const done = await deletionRequestService.complete(rita(), dto.id);
    expect(done.status).toBe('COMPLETED');
    expect((await p.user.findUniqueOrThrow({ where: { id: ids.mia! } })).deleted_at).not.toBeNull();
  });

  it('without a request, deleting an ACTIVE account stays admin-only', async () => {
    // Bea never asked. The relaxation applies only through a request.
    const { userService } = await import('../modules/users/service.js');
    await expect(userService.deleteUser(ids.bea!, ids.mona!, 'manager', undefined, mona().scope)).rejects.toThrow(/Only Admin/);
  });

  it('an admin can complete any request', async () => {
    const req = await p.accountDeletionRequest.findFirstOrThrow({ where: { user_id: ids.carl! } });
    const done = await deletionRequestService.complete(actor('admin', 'admin', { type: 'global' }), req.id);
    expect(done.status).toBe('COMPLETED');
  });
});

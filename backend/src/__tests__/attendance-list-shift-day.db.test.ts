import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Attendance list date range uses the shift's day (owner report, 2026-12-17:
 * "the attendance tab is showing nothing in manager app").
 *
 * The range filtered on expected_start, which is null for every
 * calendar-placed shift, so any dated list dropped them. The manager app
 * always sends this week's range, so its Attendance tab was empty while the
 * demo worker stood checked in. An undated request returned the row, which
 * is how it was found.
 *
 * Fixture rows are written directly; the path under test is list().
 * Real Postgres, fictional tagged data, deleted afterwards.
 */
import { getPrisma } from '../lib/db.js';
import { attendanceService } from '../modules/attendance/service.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `atl${Date.now()}`;
let hotelId = '';
let workerId = '';
let mgrId = '';
const day = new Date('2026-12-17T00:00:00.000Z');

beforeAll(async () => {
  hotelId = (await p.hotel.create({ data: { name: `${tag} Hotel`, city: 'Berlin', address: 'Teststr. 1' } })).id;
  const mk = (role: string, name: string) =>
    p.user.create({ data: { email: `${tag}-${name}@example.invalid`, password_hash: 'x', first_name: name, last_name: 'Testperson', role: role as never } });
  workerId = (await mk('WORKER', 'Mira')).id;
  mgrId = (await mk('MANAGER', 'Ada')).id;
  // A calendar placement: no work request, so no expected start time.
  const a = await p.workerAssignment.create({
    data: { worker_id: workerId, hotel_id: hotelId, assigned_by_id: mgrId, day, status: 'IN_PROGRESS', started_at: new Date('2026-12-17T08:00:00Z') },
  });
  await p.attendance.create({
    data: { assignment_id: a.id, worker_id: workerId, hotel_id: hotelId, status: 'PRESENT', check_in_at: new Date('2026-12-17T08:00:00Z'), expected_start: null },
  });
});

afterAll(async () => {
  await p.hotel.deleteMany({ where: { id: hotelId } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

const manager = () => ({ userId: mgrId, role: 'manager', scope: { type: 'hotel' as const, hotel_id: hotelId } });
const mine = (rows: { worker_id: string }[]) => rows.filter((r) => r.worker_id === workerId).length;

describe('attendance list date range', () => {
  it("includes a calendar shift with no expected start when its day is in range (the manager app's week)", async () => {
    const res = await attendanceService.list({ from: '2026-12-14', to: '2026-12-20', page: 1, per_page: 50 } as never, manager());
    expect(mine(res.data)).toBe(1);
    // The row carries the shift's day, which the app groups by.
    expect(res.data.find((r) => r.worker_id === workerId)?.day).toBe('2026-12-17');
  });

  it('includes it when the range is that single day', async () => {
    const res = await attendanceService.list({ from: '2026-12-17', to: '2026-12-17', page: 1, per_page: 50 } as never, manager());
    expect(mine(res.data)).toBe(1);
  });

  it('excludes it when its day is outside the range', async () => {
    const res = await attendanceService.list({ from: '2026-12-18', to: '2026-12-20', page: 1, per_page: 50 } as never, manager());
    expect(mine(res.data)).toBe(0);
  });
});

/**
 * Attendance verification removed (owner, 2026-12-17), columns dropped by
 * migration 20261217120000. An installed manager app's Verify button still
 * PATCHes { is_verified: true }: against the real schema that must succeed,
 * write nothing, and the record must carry no verification field at all.
 */
describe('attendance verification removed', () => {
  it('an old Verify tap succeeds, changes nothing, and the row has no verification fields', async () => {
    const before = await p.attendance.findFirstOrThrow({ where: { worker_id: workerId } });
    const dto = await attendanceService.update(before.id, { is_verified: true } as never, mgrId, 'admin');
    const after = await p.attendance.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.updated_at.getTime()).toBeGreaterThanOrEqual(before.updated_at.getTime());
    expect(after).not.toHaveProperty('is_verified');
    expect(after).not.toHaveProperty('verified_by_id');
    expect(dto).not.toHaveProperty('is_verified');
    expect(dto).not.toHaveProperty('verified_by_name');
    expect(after.status).toBe(before.status);
    const cols = await p.$queryRaw<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'Attendance' AND column_name LIKE '%verif%'`;
    expect(cols).toEqual([]);
  });
});

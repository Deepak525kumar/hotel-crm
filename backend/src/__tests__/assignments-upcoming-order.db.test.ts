import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * APPLE-W1 (2026-12-20 full-traversal audit, App Review path): a worker with
 * more shifts than fit on one page never saw TODAY's shift on Home or
 * Schedule, because the list was ordered by when each shift was booked
 * (confirmed_at desc). Today's shift, booked weeks ago, sat on page 3. The App
 * Review worker account was one of them.
 *
 * `upcoming=true` (opt-in) must put a still-running shift and today's shift
 * first, then the rest by day, and leave out finished days. The default order
 * must not change: web, Orla and the manager app depend on it.
 *
 * Real Postgres, fictional tagged data, deleted afterwards.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { loadEnv } from '../config/env.js';
import { getPrisma } from '../lib/db.js';
import { todayInCalendarTimezone } from '../lib/utils.js';
import { assignmentService } from '../modules/assignments/service.js';
import { ListAssignmentsQuerySchema } from '../modules/assignments/types.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `aup${Date.now()}`;
let hotelId = '';
let workerId = '';
let managerId = '';
const ids: Record<string, string> = {};

const dayKey = (offset: number) => {
  const d = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};

beforeAll(async () => {
  loadEnv();
  hotelId = (await p.hotel.create({ data: { name: `${tag} Hotel`, city: 'Berlin', address: 'Teststr. 1' } })).id;
  workerId = (await p.user.create({ data: { email: `${tag}-w@example.invalid`, password_hash: 'x', first_name: 'Fictional', last_name: 'Worker', role: 'WORKER' } })).id;
  managerId = (await p.user.create({ data: { email: `${tag}-m@example.invalid`, password_hash: 'x', first_name: 'Fictional', last_name: 'Manager', role: 'MANAGER' } })).id;

  const shift = async (key: string, offset: number, bookedDaysAgo: number, status: 'CONFIRMED' | 'IN_PROGRESS' | 'COMPLETED' = 'CONFIRMED') => {
    const confirmed = new Date(Date.now() - bookedDaysAgo * 86_400_000);
    ids[key] = (
      await p.workerAssignment.create({
        data: { worker_id: workerId, hotel_id: hotelId, assigned_by_id: managerId, day: dayKey(offset), status, confirmed_at: confirmed },
      })
    ).id;
  };
  await shift('past', -3, 40, 'COMPLETED');
  await shift('lastNight', -1, 30, 'IN_PROGRESS'); // night shift still running
  await shift('today', 0, 30); // booked a month ago: the one that went missing
  for (let i = 1; i <= 8; i++) await shift(`future${i}`, i, 8 - i); // booked recently
});

afterAll(async () => {
  await p.workerAssignment.deleteMany({ where: { worker_id: workerId } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
  await p.hotel.deleteMany({ where: { id: hotelId } });
});

const asWorker = { userId: workerId, role: 'worker', scope: null };
const list = (q: Record<string, string>) =>
  assignmentService.list(ListAssignmentsQuerySchema.parse(q), { ...asWorker, userId: workerId });

describe('worker shift list, upcoming=true', () => {
  it('puts the running shift and today first on page one, soonest first, and drops finished days', async () => {
    const { data, total } = await list({ upcoming: 'true', per_page: '5' });
    expect(data.map((a) => a.id)).toEqual([ids.lastNight, ids.today, ids.future1, ids.future2, ids.future3]);
    expect(total).toBe(10); // lastNight + today + 8 future; the completed past day is out
  });

  it('leaves the default order as it was: newest booked first, everything included', async () => {
    const { data, total } = await list({ per_page: '20' });
    expect(total).toBe(11);
    expect(data[0]!.id).toBe(ids.future8); // booked 0 days ago
    expect(data.map((a) => a.id).indexOf(ids.today)).toBeGreaterThan(4); // why today went missing
  });
});

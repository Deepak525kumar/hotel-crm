import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * MA-BC-1, 2026-12-20 full-traversal audit: a broadcast that reaches nobody
 * (wrong skill, nobody free, an empty roster) was reported as published like
 * any other, and the shift simply never filled. raiseBroadcast now returns
 * eligible_count, the distinct people notified, so the clients can warn.
 *
 * Real Postgres: two hotels in one group, one with a worker on its roster
 * and one with none.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { getPrisma } from '../lib/db.js';
import { loadEnv } from '../config/env.js';
import { todayInCalendarTimezone } from '../lib/utils.js';
import { jobRequestService } from '../modules/job-requests/service.js';
import type { RaiseBroadcastInput } from '../modules/job-requests/types.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `bec${Date.now()}`;
const ids = { group: '', staffed: '', empty: '', admin: '', worker: '' };

const tomorrow = () => {
  const d = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const raise = (hotel_id: string, skill: string | null = null) =>
  jobRequestService.raiseBroadcast(
    {
      hotel_id, target_role: 'WORKER', shift_date: tomorrow(), shift_start_time: '08:00', shift_end_time: '16:00',
      skills: [{ skill, headcount: 1 }],
    } as unknown as RaiseBroadcastInput,
    { userId: ids.admin, role: 'admin', scope: { type: 'global' } } as never
  );

beforeAll(async () => {
  loadEnv();
  const mk = (n: string, role: string) =>
    p.user.create({ data: { email: `${tag}-${n}@example.invalid`, password_hash: 'x', first_name: n, last_name: tag, role: role as never } });
  const [admin, worker] = await Promise.all([mk('ada', 'ADMIN'), mk('wim', 'WORKER')]);
  ids.admin = admin.id;
  ids.worker = worker.id;
  ids.group = (await p.hotelGroup.create({ data: { name: `${tag} Group` } })).id;
  ids.staffed = (await p.hotel.create({ data: { name: `${tag} Staffed`, address: 'a', city: 'Berlin', hotel_group_id: ids.group } })).id;
  ids.empty = (await p.hotel.create({ data: { name: `${tag} Empty`, address: 'b', city: 'Berlin' } })).id;
  await p.employmentRecord.create({
    data: {
      user_id: worker.id, employee_id: `${tag}-1`, job_title: 'Cleaner', start_date: new Date('2026-01-01'), status: 'ACTIVE',
      hotel_group_id: ids.group, primary_hotel_id: ids.staffed, employment_type: 'FULL_TIME',
    },
  });
});

afterAll(async () => {
  const notes = await p.notification.findMany({ where: { user_id: ids.worker }, select: { id: true } });
  await p.outboxEvent.deleteMany({ where: { aggregate_id: { in: notes.map((n) => n.id) } } });
  await p.notification.deleteMany({ where: { user_id: ids.worker } });
  await p.auditLog.deleteMany({ where: { actor_id: ids.admin } });
  await p.jobRequest.deleteMany({ where: { hotel_id: { in: [ids.staffed, ids.empty] } } });
  await p.hotel.deleteMany({ where: { id: { in: [ids.staffed, ids.empty] } } });
  await p.hotelGroup.deleteMany({ where: { id: ids.group } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('raiseBroadcast reports who it reached (MA-BC-1)', () => {
  it('a hotel with nobody on its roster: eligible_count 0, still published', async () => {
    const wr = await raise(ids.empty);
    expect(wr.eligible_count).toBe(0);
    expect(wr.status).toBe('OPEN');
  });

  it('a hotel with one free, rostered worker: eligible_count 1', async () => {
    const wr = await raise(ids.staffed);
    expect(wr.eligible_count).toBe(1);
  });
});

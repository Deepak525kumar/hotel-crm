import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * MA-9 / RM-A2, 2026-12-20 full-traversal audit: "open requests" for one hotel
 * read 0 on manager Home, 6 in Analytics and 2 in the Requests list. Owner
 * decision D9 fixed one definition -- OPEN or PARTIALLY_FILLED, shift date
 * today (Berlin) or later, within the caller's scope -- and every surface now
 * asks the server for it (`live=true` on the list, liveOpenWhere() in
 * Analytics, the same list in Orla).
 *
 * Real Postgres. Rows of every status and on both sides of today, so each
 * exclusion is exercised, plus a second hotel to prove scope still applies.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import type { Request } from 'express';
import { getPrisma } from '../lib/db.js';
import { loadEnv } from '../config/env.js';
import { todayInCalendarTimezone } from '../lib/utils.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { jobRequestService } from '../modules/job-requests/service.js';
import { analyticsService } from '../modules/analytics/service.js';
import { listTeamRequests } from '../modules/chatbot/tools/definitions/everyday.tools.js';
import { actorFromRequest } from '../modules/chatbot/tools/actor.js';
import type { ListWorkRequestsQuery } from '../modules/job-requests/types.js';

jest.setTimeout(60_000);

const p = getPrisma();
const tag = `jrod${Date.now()}`;
const ids = { hotel: '', other: '', mgr: '', otherMgr: '' };

const day = (offset: number) => {
  const d = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};
const query = (q: Partial<ListWorkRequestsQuery>) => ({ page: 1, per_page: 100, ...q }) as ListWorkRequestsQuery;
const mgrActor = () => ({ userId: ids.mgr, role: 'manager', scope: { type: 'hotel' as const, hotel_id: ids.hotel } });

beforeAll(async () => {
  loadEnv();
  const mk = (n: string) =>
    p.user.create({ data: { email: `${tag}-${n}@example.invalid`, password_hash: 'x', first_name: n, last_name: tag, role: 'MANAGER' } });
  const [m, o] = await Promise.all([mk('mona'), mk('otto')]);
  ids.mgr = m.id;
  ids.otherMgr = o.id;
  ids.hotel = (await p.hotel.create({ data: { name: `${tag} Lindenhof`, address: 'a', city: 'Berlin', manager_user_id: m.id } })).id;
  ids.other = (await p.hotel.create({ data: { name: `${tag} Elsewhere`, address: 'b', city: 'Berlin', manager_user_id: o.id } })).id;

  const req = (hotel: string, position: string, offset: number, status: string, start = '08:00') =>
    p.jobRequest.create({
      data: {
        hotel_id: hotel, created_by_id: ids.mgr, position, shift_date: day(offset), shift_start_time: start, shift_end_time: '16:00',
        status: status as never, workers_needed: 2,
      },
    });
  await req(ids.hotel, 'past-open', -1, 'OPEN'); // over: not open any more
  await req(ids.hotel, 'later-partial', 3, 'PARTIALLY_FILLED');
  await req(ids.hotel, 'today-late', 0, 'OPEN', '14:00');
  await req(ids.hotel, 'today-early', 0, 'OPEN', '06:00');
  await req(ids.hotel, 'filled', 2, 'FILLED');
  await req(ids.hotel, 'cancelled', 2, 'CANCELLED');
  await req(ids.other, 'other-hotel', 1, 'OPEN');
});

afterAll(async () => {
  await p.jobRequest.deleteMany({ where: { hotel_id: { in: [ids.hotel, ids.other] } } });
  await p.hotel.deleteMany({ where: { id: { in: [ids.hotel, ids.other] } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

const OPEN_SOONEST_FIRST = ['today-early', 'today-late', 'later-partial'];

describe('one definition of "open requests" (D9)', () => {
  it('the list, live=true: open or part-filled, today onwards, soonest first, own hotel only', async () => {
    const { data, total } = await jobRequestService.list(query({ live: 'true' }), mgrActor());
    expect(data.map((r) => r.position)).toEqual(OPEN_SOONEST_FIRST);
    expect(total).toBe(3);
  });

  it('Analytics counts the same requests (it counted past shifts too)', async () => {
    const summary = await analyticsService.getHotelSummary(ids.hotel);
    expect(summary.open_requests.count).toBe(3);
    expect(summary.open_requests.workers_needed).toBe(6);
  });

  it("Orla's open-requests answer lists the same requests", async () => {
    const actor = actorFromRequest({
      auth: { userId: ids.mgr, role: 'manager', permissions: ROLE_PERMISSIONS.MANAGER ?? [], scope: { type: 'hotel', hotel_id: ids.hotel } },
    } as unknown as Request);
    const raw = (await listTeamRequests.invoke({}, actor)) as { rows: Array<{ position: string }> };
    expect(raw.rows.map((r) => r.position)).toEqual(OPEN_SOONEST_FIRST);
  });

  it('the default list is unchanged: every status, newest shift first', async () => {
    const { data } = await jobRequestService.list(query({}), mgrActor());
    expect(data).toHaveLength(6);
    expect(data[0]!.position).toBe('later-partial');
  });

  it('a manager of another hotel sees none of them', async () => {
    const { data } = await jobRequestService.list(query({ live: 'true' }), {
      userId: ids.otherMgr, role: 'manager', scope: { type: 'hotel', hotel_id: ids.other },
    });
    expect(data.map((r) => r.position)).toEqual(['other-hotel']);
  });
});

import { describe, it, expect, jest, beforeEach } from '@jest/globals';

/**
 * Free-text search on GET /attendance (manager app, 2026-12-11).
 *
 * Server-side because the list pages at 20: a client-side filter searches
 * only the page it holds and reports "nobody" while the person is on page 2.
 *
 * As with assignments-search.test.ts, the property that matters most is that
 * search can only NARROW: the manager / regional-manager scope is written to
 * `where.hotel_id` / `where.hotel`, and a top-level `OR` with a `hotel` clause
 * would silently overwrite it.
 */

jest.mock('../lib/logger.js', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

const mockAttendance = {
  findMany: jest.fn() as jest.MockedFunction<(...a: any[]) => any>,
  count: jest.fn() as jest.MockedFunction<(...a: any[]) => any>,
};
const mockPrisma = { attendance: mockAttendance };
jest.mock('../lib/db.js', () => ({ getPrisma: () => mockPrisma }));

import { attendanceService } from '../modules/attendance/service.js';
import { ListAttendanceQuerySchema } from '../modules/attendance/types.js';
import { escapeLikeTerm } from '../lib/like-escape.js';

const whereOf = () => mockAttendance.findMany.mock.calls[0][0].where;
const listWith = (q: Record<string, unknown>, actor: any) =>
  attendanceService.list(ListAttendanceQuerySchema.parse(q), actor);

beforeEach(() => {
  jest.clearAllMocks();
  mockAttendance.findMany.mockResolvedValue([]);
  mockAttendance.count.mockResolvedValue(0);
});

describe('attendance search', () => {
  it('searches first name, last name and hotel name, case-insensitively', async () => {
    await listWith({ q: 'Anna' }, { userId: 'a', role: 'admin', scope: { type: 'global' } });
    const or = whereOf().AND[0].OR;
    expect(or.map((c: Record<string, unknown>) => Object.keys(c)[0])).toEqual(['worker', 'worker', 'hotel']);
    for (const clause of or) expect(JSON.stringify(clause)).toContain('"mode":"insensitive"');
  });

  it('a full name must match the same person word by word', async () => {
    await listWith({ q: 'anna kowal' }, { userId: 'a', role: 'admin', scope: { type: 'global' } });
    const both = whereOf().AND[0].OR[3].AND;
    expect(both).toHaveLength(2);
    expect(JSON.stringify(both)).toContain('"contains":"anna"');
    expect(JSON.stringify(both)).toContain('"contains":"kowal"');
  });

  it('escapes LIKE wildcards so "%" does not match everyone', async () => {
    await listWith({ q: '100%' }, { userId: 'a', role: 'admin', scope: { type: 'global' } });
    const clause = whereOf().AND[0].OR[0];
    expect(clause.worker.first_name.contains).toBe(escapeLikeTerm('100%'));
  });

  it("cannot widen a hotel manager's scope", async () => {
    await listWith(
      { q: 'East' },
      { userId: 'm', role: 'manager', scope: { type: 'hotel', hotel_id: 'h1' } }
    );
    const where = whereOf();
    expect(where.hotel_id).toBe('h1');
    expect(where.OR).toBeUndefined();
  });

  it("cannot widen a regional manager's group scope", async () => {
    await listWith(
      { q: 'East' },
      { userId: 'r', role: 'regional_manager', scope: { type: 'hotel_group', hotel_group_id: 'g1' } }
    );
    const where = whereOf();
    expect(where.hotel).toEqual({ hotel_group_id: 'g1' });
    expect(where.AND[0].OR).toHaveLength(3);
  });

  it('no search term adds no clause', async () => {
    await listWith({}, { userId: 'a', role: 'admin', scope: { type: 'global' } });
    expect(whereOf().AND).toBeUndefined();
  });

  it('rejects a term over 100 characters', () => {
    expect(ListAttendanceQuerySchema.safeParse({ q: 'x'.repeat(101) }).success).toBe(false);
  });

  it('open=true means checked in and not out yet', async () => {
    await listWith({ open: 'true' }, { userId: 'a', role: 'admin', scope: { type: 'global' } });
    expect(whereOf().check_in_at).toEqual({ not: null });
    expect(whereOf().check_out_at).toBeNull();
  });

  it('no open flag adds no check-in clause', async () => {
    await listWith({}, { userId: 'a', role: 'admin', scope: { type: 'global' } });
    expect(whereOf().check_in_at).toBeUndefined();
  });
});

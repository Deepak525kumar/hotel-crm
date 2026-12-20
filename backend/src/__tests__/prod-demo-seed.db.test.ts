import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * The production demo seed and its teardown (owner, 2026-12-20), against a
 * REAL Postgres. The two promises that matter in production are tested at the
 * data layer: seeding queues no email (each would be a paid Resend send to an
 * address that does not exist), and teardown leaves nothing behind while
 * leaving real data alone -- including a real row that points at a seeded one,
 * which must be detached, never deleted.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { getPrisma } from '../lib/db.js';
import { seedDemo, teardownDemo, residueOf, domainOf, TeardownRefusedError } from '../lib/prod-demo.js';

jest.setTimeout(300_000);
const p = getPrisma();
const tag = `demo-t${Date.now()}`;
let realUserId = '', realHotelId = '';
let dryCounts: Record<string, number> = {};

beforeAll(async () => {
  // Real (non-seeded) data that must survive teardown untouched.
  const u = await p.user.create({ data: { email: `${tag}-real@example.invalid`, password_hash: 'x', first_name: 'Real', last_name: 'Person', role: 'MANAGER' } });
  const h = await p.hotel.create({ data: { name: `${tag} Real Hotel`, city: 'Berlin', address: 'Echtweg 1', manager_user_id: u.id } });
  realUserId = u.id;
  realHotelId = h.id;
});

afterAll(async () => {
  await teardownDemo(p, tag).catch(() => undefined);
  await p.hotel.deleteMany({ where: { id: realHotelId } });
  await p.user.deleteMany({ where: { id: realUserId } });
  await p.$disconnect();
});

describe('prod demo seed', () => {
  it('refuses a tag that could match real data', async () => {
    await expect(seedDemo(p, { tag: 'gmail.com', passwordHash: '$2b$10$x' })).rejects.toThrow(/Bad seed tag/);
    await expect(teardownDemo(p, '')).rejects.toThrow(/Bad seed tag/);
  });

  it('seeds every role across regions, with history, and queues no email', async () => {
    const before = await p.outboxEvent.count({ where: { transport: 'EMAIL' } });
    const r = await seedDemo(p, { tag, passwordHash: '$2b$10$abcdefghijklmnopqrstuv', workersPerHotel: 2, historyDays: 3, futureDays: 2 });

    expect(await p.outboxEvent.count({ where: { transport: 'EMAIL' } })).toBe(before);
    const roles = await p.user.groupBy({ by: ['role'], where: { email: { endsWith: domainOf(tag) } }, _count: true });
    const byRole = Object.fromEntries(roles.map((x) => [x.role, x._count]));
    expect(byRole).toMatchObject({ ADMIN: 1, REGIONAL_MANAGER: 3, MANAGER: 8, CHECKER: 11 });
    expect(byRole.WORKER).toBe(8 * 2 + 5);
    expect(r.counts.people).toBeLessThanOrEqual(100);
    expect(r.counts.groups).toBe(4);
    expect(r.counts.hotels).toBe(9);

    // Read back what the apps will show: placements on today's calendar, history, an open request.
    const hotels = await p.hotel.findMany({ where: { contact_email: { endsWith: domainOf(tag) } }, select: { id: true } });
    const hotelIds = hotels.map((h) => h.id);
    expect(await p.calendarEntry.count({ where: { hotel_id: { in: hotelIds } } })).toBeGreaterThan(20);
    expect(await p.roomLog.count({ where: { hotel_id: { in: hotelIds } } })).toBeGreaterThan(0);
    expect(await p.jobRequest.count({ where: { hotel_id: { in: hotelIds }, status: 'OPEN' } })).toBe(16);
    expect(await p.user.count({ where: { email: `edge-left${domainOf(tag)}`, is_active: false } })).toBe(1);
    // The leaderboard reads this aggregate; before the refresh step it was 0 for everyone (RM-LB-1).
    const rated = await p.workerOverallRating.count({ where: { worker: { email: { endsWith: domainOf(tag) } }, total_ratings: { gt: 0 } } });
    expect(rated).toBeGreaterThan(0);
    // Today's check-ins must not lie in the future, or no seeded worker can finish a room.
    expect(await p.workerAssignment.count({ where: { worker: { email: { endsWith: domainOf(tag) } }, status: 'IN_PROGRESS', started_at: { gt: new Date() } } })).toBe(0);
  });

  it('a dry-run teardown writes nothing', async () => {
    const before = await residueOf(p, tag);
    const r = await teardownDemo(p, tag, { dryRun: true });
    expect(r.deleted.User).toBeGreaterThan(0);
    dryCounts = r.deleted;
    expect(await residueOf(p, tag)).toEqual(before);
  });

  // SR-17 (2026-12-20 audit): on production, real data touched by the
  // teardown must stop it BEFORE anything is written, not be reported after.
  it('with refuseOutsideSeed, refuses before writing when real data would be detached or deleted', async () => {
    const seededMgr = await p.user.findFirstOrThrow({ where: { email: `mgr11${domainOf(tag)}` } });
    const seededHotel = await p.hotel.findFirstOrThrow({ where: { contact_email: { endsWith: domainOf(tag) } } });
    // Detached: a real hotel run by a seeded manager.
    await p.hotel.update({ where: { id: realHotelId }, data: { manager_user_id: seededMgr.id } });
    // Deleted: a real person's notification hanging off a seeded hotel.
    const note = await p.notification.create({
      data: { user_id: realUserId, hotel_id: seededHotel.id, type: 'SYSTEM', title: 'Fictional', message: 'Fictional' },
    });
    const before = await residueOf(p, tag);

    const refused = await teardownDemo(p, tag, { refuseOutsideSeed: true }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(TeardownRefusedError);
    const preview = (refused as TeardownRefusedError).preview;
    expect(preview.nulledOutsideSeed['Hotel.manager_user_id']).toBe(1);
    expect(preview.realUserRefs['Notification.user_id']).toBe(1);

    expect(await residueOf(p, tag)).toEqual(before);
    expect(await p.notification.findUnique({ where: { id: note.id } })).not.toBeNull();
    expect((await p.hotel.findUnique({ where: { id: realHotelId } }))?.manager_user_id).toBe(seededMgr.id);
    // Leave the pointer for the next case; remove only the extra row, so the
    // dry-run counts above still describe the real run below.
    await p.notification.delete({ where: { id: note.id } });
  });

  it('teardown removes every seeded row and detaches, never deletes, real rows pointing in', async () => {
    // A real hotel managed by a seeded manager: the pointer must be cleared, the hotel kept.
    const seededMgr = await p.user.findFirstOrThrow({ where: { email: `mgr11${domainOf(tag)}` } });
    await p.hotel.update({ where: { id: realHotelId }, data: { manager_user_id: seededMgr.id } });

    const r = await teardownDemo(p, tag);
    expect(await residueOf(p, tag)).toEqual({ users: 0, groups: 0, hotels: 0 });
    expect(r.nulledOutsideSeed['Hotel.manager_user_id']).toBe(1);
    // The dry run is what gets checked before the production run, so it must count what is really deleted.
    expect(r.deleted).toEqual(dryCounts);
    expect(await p.hotel.findUnique({ where: { id: realHotelId } })).toMatchObject({ manager_user_id: null });
    expect(await p.user.findUnique({ where: { id: realUserId } })).not.toBeNull();
    expect(await p.roomLog.count({ where: { worker_id: seededMgr.id } })).toBe(0);
  });

  it('re-seeding the same tag replaces it instead of duplicating', async () => {
    await seedDemo(p, { tag, passwordHash: '$2b$10$abcdefghijklmnopqrstuv', workersPerHotel: 1, historyDays: 1, futureDays: 1 });
    await seedDemo(p, { tag, passwordHash: '$2b$10$abcdefghijklmnopqrstuv', workersPerHotel: 1, historyDays: 1, futureDays: 1 });
    expect((await residueOf(p, tag)).groups).toBe(4);
    await teardownDemo(p, tag);
    expect(await residueOf(p, tag)).toEqual({ users: 0, groups: 0, hotels: 0 });
  });
});

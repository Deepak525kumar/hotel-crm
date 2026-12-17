import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Room board hotel selector lists only live hotels (owner report, 2026-12-17):
 * "the room board hotel selector is showing all of the hotels, not the active
 * ones". board().hotels returned every hotel row in scope, deactivated and
 * deleted ones included, so an admin's selector offered all ten production
 * hotels and a regional manager's offered switched-off hotels in the group.
 *
 * Real Postgres, fictional tagged data, deleted afterwards.
 */
import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';

jest.setTimeout(60_000);

const p = getPrisma();
const hk = new HousekeepingService();
const tag = `hkl${Date.now()}`;
const ids: Record<'live' | 'off' | 'gone' | 'elsewhere', string> = { live: '', off: '', gone: '', elsewhere: '' };
let groupId = '';
let otherGroupId = '';
let adminId = '';

beforeAll(async () => {
  const g = await p.hotelGroup.create({ data: { name: `${tag} Group` } });
  const g2 = await p.hotelGroup.create({ data: { name: `${tag} Other` } });
  groupId = g.id;
  otherGroupId = g2.id;
  const mk = (name: string, extra: Record<string, unknown>, group = groupId) =>
    p.hotel.create({ data: { name: `${tag} ${name}`, city: 'Berlin', address: 'Teststr. 1', hotel_group_id: group, ...extra } });
  ids.live = (await mk('Live', {})).id;
  ids.off = (await mk('Off', { is_active: false })).id;
  ids.gone = (await mk('Gone', { is_active: false, deleted_at: new Date() })).id;
  ids.elsewhere = (await mk('Elsewhere', {}, otherGroupId)).id;
  adminId = (await p.user.create({
    data: { email: `${tag}-admin@example.invalid`, password_hash: 'x', first_name: 'Ada', last_name: 'Testperson', role: 'ADMIN' as never },
  })).id;
});

afterAll(async () => {
  await p.hotel.deleteMany({ where: { name: { startsWith: tag } } });
  await p.hotelGroup.deleteMany({ where: { id: { in: [groupId, otherGroupId] } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

const mine = (hotels: { name: string }[]) => hotels.map((h) => h.name).filter((n) => n.startsWith(tag)).sort();

describe('room board hotel selector', () => {
  it('an admin is offered live hotels only, never deactivated or deleted ones', async () => {
    const board = await hk.board({ userId: adminId, role: 'admin' }, {});
    expect(mine(board.hotels)).toEqual([`${tag} Elsewhere`, `${tag} Live`]);
  });

  it("a regional manager is offered only their group's live hotels", async () => {
    const rm = { userId: adminId, role: 'regional_manager', scope: { type: 'hotel_group' as const, hotel_group_id: groupId } };
    const board = await hk.board(rm, {});
    expect(mine(board.hotels)).toEqual([`${tag} Live`]);
    // One live hotel in the group: the board opens it rather than asking.
    expect(board.hotel?.id).toBe(ids.live);
  });

  it('a hotel manager still sees their own hotel', async () => {
    const mgr = { userId: adminId, role: 'manager', scope: { type: 'hotel' as const, hotel_id: ids.live } };
    const board = await hk.board(mgr, {});
    expect(board.hotels.map((h) => h.id)).toEqual([ids.live]);
  });
});

import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Found 2026-12-18 on a simulator walk-through: a hotel manager's Hotel groups
 * screen printed the regional manager's raw user id under the group name. The
 * list sent only regional_manager_user_id, and the client resolved it against
 * a user list a hotel manager may not read. The list now flattens the RM's
 * name, as getHotel() already did, so no caller needs another endpoint.
 *
 * Real Postgres, fictional tagged data, deleted afterwards.
 */
import { loadEnv } from '../config/env.js';
import { getPrisma } from '../lib/db.js';
import { CrmService } from '../modules/crm/service.js';

jest.setTimeout(60_000);

const p = getPrisma();
const crm = new CrmService();
const tag = `hgrm${Date.now()}`;
let withRm = '';
let vacant = '';
let hotelInGroup = '';

beforeAll(async () => {
  loadEnv();
  const rm = await p.user.create({
    data: { email: `${tag}-rm@example.invalid`, password_hash: 'x', first_name: 'Rhea', last_name: 'Testperson', role: 'REGIONAL_MANAGER' as never },
  });
  withRm = (await p.hotelGroup.create({ data: { name: `${tag} A`, regional_manager_user_id: rm.id } })).id;
  vacant = (await p.hotelGroup.create({ data: { name: `${tag} B` } })).id;
  hotelInGroup = (await p.hotel.create({ data: { name: `${tag} Hotel`, city: 'Berlin', address: 'Teststr. 1', hotel_group_id: withRm } })).id;
});

afterAll(async () => {
  await p.hotel.deleteMany({ where: { name: { startsWith: tag } } });
  await p.hotelGroup.deleteMany({ where: { name: { startsWith: tag } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('hotel group list', () => {
  it("carries the regional manager's name, and null for a vacant group", async () => {
    const { hotelGroups } = await crm.listHotelGroups({ page: 1, limit: 100 } as never, { role: 'admin', scope: { type: 'global' } });
    const mine = hotelGroups.filter((g) => g.name.startsWith(tag));
    const a = mine.find((g) => g.id === withRm)!;
    const b = mine.find((g) => g.id === vacant)!;
    expect(a.regional_manager_name).toBe('Rhea Testperson');
    expect(a.regional_manager_user_id).toBeTruthy();
    expect(b.regional_manager_name).toBeNull();
    // Only the name is flattened; the related user row itself is not sent.
    expect('regional_manager' in a).toBe(false);
  });

  it('a hotel manager sees the name too, for their own group', async () => {
    const { hotelGroups } = await crm.listHotelGroups({ page: 1, limit: 100 } as never, {
      role: 'manager',
      scope: { type: 'hotel', hotel_id: hotelInGroup },
    });
    expect(hotelGroups.map((g) => [g.id, g.regional_manager_name])).toEqual([[withRm, 'Rhea Testperson']]);
  });
});

import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Clearing a hotel's coordinates removes its geofence (2026-12-16), against a
 * REAL Postgres.
 *
 * Reported while preparing the App Review demo hotel: PATCH /crm/hotels/:id
 * with `{"latitude":null,"longitude":null}` answered 200 and the hotel kept
 * its coordinates. The schema had been made nullable for exactly this ("Bug
 * 15"), but updateHotel wrote `data.latitude ?? hotel.latitude`, which turns
 * the explicit null back into the old value. With the geofence still on, every
 * check-in from Apple's reviewers would have been refused.
 *
 * Read back from the row, not the return value: on this codebase a success
 * response has more than once meant nothing was written.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { getPrisma } from '../lib/db.js';
import { crmService } from '../modules/crm/service.js';
import { geoService } from '../modules/geo/service.js';

jest.setTimeout(60_000);
const p = getPrisma();
const tag = `hgc${Date.now()}`;
let hotelId = '';
let adminId = '';

beforeAll(async () => {
  const admin = await p.user.create({
    data: { email: `${tag}-admin@example.invalid`, password_hash: 'x', first_name: 'Alma', last_name: 'Beispiel', role: 'ADMIN' as never },
  });
  adminId = admin.id;
  const h = await p.hotel.create({
    data: { name: `${tag} Seeblick`, city: 'Berlin', address: 'Probeweg 1', latitude: 52.52, longitude: 13.405 },
  });
  hotelId = h.id;
});

afterAll(async () => {
  await p.hotel.deleteMany({ where: { id: hotelId } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('updateHotel coordinates', () => {
  it('leaves the coordinates alone when they are not sent', async () => {
    await crmService.updateHotel(hotelId, { timezone: 'America/Los_Angeles' }, adminId, 'admin');
    const row = await p.hotel.findUniqueOrThrow({ where: { id: hotelId } });
    expect(row.latitude).toBeCloseTo(52.52);
    expect(row.longitude).toBeCloseTo(13.405);
    expect(row.timezone).toBe('America/Los_Angeles');
  });

  it('clears the coordinates when null is sent, which turns the geofence off', async () => {
    expect(await geoService.isGeofenceConfigured(hotelId)).toBe(true);
    await crmService.updateHotel(hotelId, { latitude: null, longitude: null }, adminId, 'admin');
    const row = await p.hotel.findUniqueOrThrow({ where: { id: hotelId } });
    expect(row.latitude).toBeNull();
    expect(row.longitude).toBeNull();
    expect(await geoService.isGeofenceConfigured(hotelId)).toBe(false);
  });

  it('sets new coordinates when numbers are sent', async () => {
    await crmService.updateHotel(hotelId, { latitude: 48.137, longitude: 11.575 }, adminId, 'admin');
    const row = await p.hotel.findUniqueOrThrow({ where: { id: hotelId } });
    expect(row.latitude).toBeCloseTo(48.137);
    expect(row.longitude).toBeCloseTo(11.575);
  });
});

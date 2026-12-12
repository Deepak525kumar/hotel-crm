import { describe, it, expect, jest } from '@jest/globals';

const mockEnv = { FEATURE_ROOM_BOARD: false };
jest.mock('../config/env.js', () => ({ getEnv: () => mockEnv }));
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { ImportRoomsSchema, SetOccupancySchema, SetRoomStatusSchema } from '../modules/housekeeping/types.js';

/**
 * Room board (ADR-076): the gates that fail silently if they regress.
 * Behaviour against a real database is verified in the data-layer run
 * (docs/10-testing/e2e/runs/2026-12-13-room-board-backend.md).
 */
const routes = readFileSync(join(__dirname, '../modules/housekeeping/routes.ts'), 'utf8');

describe('housekeeping route gates', () => {
  it('every manager gate admits regional_manager (role gates are exact-match)', () => {
    expect(routes).toMatch(/const MANAGERS = \['admin', 'manager', 'regional_manager'\]/);
    // No gate lists 'manager' on its own, bypassing MANAGERS.
    expect(routes).not.toMatch(/requireRole\(\[?'manager'/);
  });

  it('only workers start, cancel and finish rooms', () => {
    for (const verb of ['start', 'cancel', 'finish']) {
      expect(routes).toMatch(new RegExp(`'/rooms/:room_id/${verb}', requireRole\\('worker'\\)`));
    }
  });

  it('uses only tokens the real roles hold (no fabricated permission)', () => {
    const used = [...routes.matchAll(/requirePermission\('([^']+)'\)/g)].map((m) => m[1]!);
    expect(new Set(used)).toEqual(new Set(['rooms:read', 'rooms:write']));
    for (const role of ['ADMIN', 'MANAGER', 'REGIONAL_MANAGER', 'WORKER', 'CHECKER'] as const) {
      expect(ROLE_PERMISSIONS[role]).toContain('rooms:read');
    }
    for (const role of ['ADMIN', 'MANAGER', 'REGIONAL_MANAGER', 'WORKER'] as const) {
      expect(ROLE_PERMISSIONS[role]).toContain('rooms:write');
    }
  });
});

describe('housekeeping request schemas', () => {
  it('refuse identity fields: the actor always comes from req.auth', () => {
    expect(() => SetOccupancySchema.parse({ hotel_id: 'h', rooms: [{ room: '1', occupancy: 'VACANT' }], worker_id: 'x' })).toThrow();
    expect(() => ImportRoomsSchema.parse({ hotel_id: 'h', rooms: [{ floor: 'a', number: '1' }], role: 'admin' })).toThrow();
    expect(() => SetRoomStatusSchema.parse({ status: 'DND', cleaned_by_id: 'x' })).toThrow();
  });

  it('caps a room number at what RoomLog accepts', () => {
    expect(() => SetOccupancySchema.parse({ hotel_id: 'h', rooms: [{ room: 'x'.repeat(33), occupancy: 'VACANT' }] })).toThrow();
  });
});

describe('features endpoint (kill switch)', () => {
  it('exposes only the room_board switch, and follows the env flag', async () => {
    const { publicFeatures } = await import('../config/feature-flags.js');
    expect(publicFeatures()).toEqual({ room_board: false });
    mockEnv.FEATURE_ROOM_BOARD = true;
    expect(publicFeatures()).toEqual({ room_board: true });
  });
});

import { describe, it, expect, jest, beforeEach } from '@jest/globals';

/**
 * Room board cutover (ROOM_BOARD_PLAN step 6): one switch. With
 * FEATURE_ROOM_BOARD on, the typed-room tools are gone from every manifest
 * and refused by the executor (an older app's chip calls the executor
 * directly); with it off they are back. Orla never offers two ways to do one
 * thing, and rollback is the same switch.
 */

let boardOn = false;
jest.mock('../config/feature-flags.js', () => {
  const actual = jest.requireActual('../config/feature-flags.js') as Record<string, unknown>;
  return { ...actual, isRoomBoardEnabled: () => boardOn };
});
jest.mock('../lib/logger.js', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import type { Request } from 'express';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import { actorFromRequest } from '../modules/chatbot/tools/actor.js';
import { listTools, offeredTo, resolveTool } from '../modules/chatbot/tools/registry.js';
import { executeTool } from '../modules/chatbot/tools/executor.js';
import { ChatbotService } from '../modules/chatbot/service.js';

const RETIRED = ['rooms.my_rooms', 'rooms.fix_my_room', 'rooms.record_worker_count', 'rooms.log_cleaned'];
const REPLACEMENTS = ['housekeeping.my_rooms_today', 'housekeeping.start_room', 'housekeeping.finish_room', 'housekeeping.set_occupancy'];

const actor = (role: string) =>
  actorFromRequest({
    auth: { userId: `u-${role}`, role, permissions: ROLE_PERMISSIONS[role.toUpperCase()] ?? [], scope: { type: 'self' } },
  } as unknown as Request);

describe('room board cutover switch', () => {
  beforeEach(() => {
    boardOn = false;
  });

  it('marks exactly the typed-room tools as retired', () => {
    expect(listTools().filter((t) => t.retiredByRoomBoard).map((t) => t.name).sort()).toEqual([...RETIRED].sort());
  });

  it('off: the typed tools are offered; on: hidden from every role, replacements stay', () => {
    const svc = new ChatbotService();
    const names = (role: string) => svc.listAvailableTools(actor(role)).map((t) => t.name);
    expect(names('worker')).toContain('rooms.my_rooms');
    boardOn = true;
    for (const role of ['worker', 'checker', 'manager', 'regional_manager', 'admin']) {
      for (const name of RETIRED) expect(names(role)).not.toContain(name);
    }
    for (const name of REPLACEMENTS) expect(resolveTool(name)).toBeDefined();
    expect(names('worker')).toContain('housekeeping.my_rooms_today');
    expect(offeredTo(resolveTool('rooms.my_rooms')!, 'worker')).toBe(false);
  });

  it('on: the executor refuses a retired tool even when called directly (old app chip)', async () => {
    boardOn = true;
    const out = await executeTool({ toolName: 'rooms.my_rooms', rawArgs: {}, actor: actor('worker') } as never);
    expect(JSON.stringify(out)).toContain('replaced by the room board');
  });
});

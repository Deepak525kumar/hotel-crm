import { describe, it, expect, jest } from '@jest/globals';

/**
 * quality.my_inspections had no tool-level test, and for months it read
 * `raw.data` and an `outcome` field that listOwnChecks never returned --
 * every checker was told "No inspections recorded." (found 2026-12-09).
 * These run the compressor against the REAL toCheckDto shape.
 */
const mockListOwnChecks = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
jest.mock('../modules/quality/service.js', () => ({ qualityService: { listOwnChecks: mockListOwnChecks } }));

import { listMyInspections } from '../modules/chatbot/tools/definitions/self-service.tools.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';

const check = (over: Record<string, unknown> = {}) => ({
  id: 'qc_secret',
  assignment_id: 'asg_secret',
  day: '2026-12-08',
  room_number: '214',
  score: 72,
  status: 'COMPLETED',
  rework_required: false,
  created_at: '2026-12-08T09:00:00.000Z',
  worker: { id: 'w_secret', first_name: 'Anna', last_name: 'Braun' },
  hotel: { id: 'h_secret', name: 'Hotel One', city: 'Munich' },
  ...over,
});

describe('quality.my_inspections', () => {
  it('summarises the checks listOwnChecks actually returns', () => {
    const out = listMyInspections.compress({
      checks: [check(), check({ room_number: '215', rework_required: true, status: 'REWORK_REQUIRED' })],
      pagination: { total: 2 },
    });
    expect(out.summary).toBe('2 inspections, 1 sent for rework.');
    expect(out.data).toEqual([
      { room: '214', score: 72, outcome: 'completed', worker: 'Anna Braun', hotel: 'Hotel One', day: '2026-12-08' },
      { room: '215', score: 72, outcome: 'rework', worker: 'Anna Braun', hotel: 'Hotel One', day: '2026-12-08' },
    ]);
    // No ids travel to the model.
    expect(JSON.stringify(out)).not.toMatch(/_secret/);
  });

  it('says so when there are none', () => {
    expect(listMyInspections.compress({ checks: [], pagination: { total: 0 } }).summary).toBe('No inspections recorded.');
  });

  it('is offered to checkers, not to workers or managers, who inspect nothing', () => {
    const perm = listMyInspections.permission as string;
    expect(ROLE_PERMISSIONS.CHECKER).toContain(perm);
    expect(ROLE_PERMISSIONS.WORKER).not.toContain(perm);
    expect(ROLE_PERMISSIONS.MANAGER).not.toContain(perm);
  });
});

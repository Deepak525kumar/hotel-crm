import { isHiddenRework, type ReworkBoardState } from '@/lib/rework-visibility';

const shift = { id: 's1', rework_of_assignment_id: null };
const rework = { id: 'r1', rework_of_assignment_id: 's0' };
const state = (over: Partial<ReworkBoardState>): ReworkBoardState => ({
  decided: true, boardOn: true, hasHotel: true, failed: false, ids: new Set(), ...over,
});

describe('isHiddenRework', () => {
  it('never hides an ordinary shift', () => {
    expect(isHiddenRework(shift, state({ decided: false }))).toBe(false);
    expect(isHiddenRework(shift, state({ hasHotel: false }))).toBe(false);
  });

  // Review 2026-12-14: rework rows flashed in and vanished as the board arrived.
  it('holds a rework row back until the board has answered', () => {
    expect(isHiddenRework(rework, state({ decided: false }))).toBe(true);
  });

  // Reported 2026-12-14: "rework is still being shown in the schedule tab"
  // for a worker who had not checked in, whose board is therefore empty.
  it('hides rework while the worker is not checked in', () => {
    expect(isHiddenRework(rework, state({ hasHotel: false }))).toBe(true);
  });

  it('when checked in, hides it only if its room is on the board', () => {
    expect(isHiddenRework(rework, state({ ids: new Set(['r1']) }))).toBe(true);
    expect(isHiddenRework(rework, state({ ids: new Set() }))).toBe(false);
  });

  it('shows it when the board is off or failed, so it is never unreachable', () => {
    expect(isHiddenRework(rework, state({ boardOn: false, hasHotel: false }))).toBe(false);
    expect(isHiddenRework(rework, state({ failed: true, hasHotel: false }))).toBe(false);
  });
});

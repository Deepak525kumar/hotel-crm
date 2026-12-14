import { isHiddenRework } from '@/lib/rework-visibility';

// Review 2026-12-14: rework rows flashed onto Home and Schedule and vanished
// a moment later, once the room board arrived.
describe('isHiddenRework', () => {
  const shift = { id: 's1', rework_of_assignment_id: null };
  const rework = { id: 'r1', rework_of_assignment_id: 's0' };

  it('never hides an ordinary shift, decided or not', () => {
    expect(isHiddenRework(shift, { decided: false, ids: new Set() })).toBe(false);
    expect(isHiddenRework(shift, { decided: true, ids: new Set(['s1']) })).toBe(false);
  });

  it('holds a rework row back until the board has answered', () => {
    expect(isHiddenRework(rework, { decided: false, ids: new Set() })).toBe(true);
  });

  it('then hides it only when its room is on the board', () => {
    expect(isHiddenRework(rework, { decided: true, ids: new Set(['r1']) })).toBe(true);
    // Not on the board (or the board failed to load): the shift list is the way in.
    expect(isHiddenRework(rework, { decided: true, ids: new Set() })).toBe(false);
  });
});

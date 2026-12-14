import { describe, it, expect } from '@jest/globals';
import { applyBreak } from '../modules/housekeeping/earned-time.js';

// Owner, 2026-12-15: +30 min break, once, only when earned time is
// strictly over 4 h.
describe('applyBreak', () => {
  it.each([
    [0, 0, 0],
    [239, 239, 0],
    [240, 240, 0],
    [241, 271, 30],
    [270, 300, 30],
    [600, 630, 30],
  ])('%i room minutes -> %i total (%i break)', (rooms, total, brk) => {
    expect(applyBreak(rooms)).toEqual({ total, break_minutes: brk });
  });
});

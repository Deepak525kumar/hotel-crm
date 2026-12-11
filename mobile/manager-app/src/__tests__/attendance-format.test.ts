
import { clockTime, isStillCheckedIn, rangeFor } from '@/lib/attendance-format';

describe('attendance list helpers (2026-12-11)', () => {
  it('shows check-in times as Berlin wall-clock, not UTC', () => {
    // 06:58Z in winter is 07:58 in Berlin; the list used to print the raw ISO.
    expect(clockTime('2026-12-11T06:58:03.000Z')).toBe('07:58');
    expect(clockTime('2026-07-01T05:00:00.000Z')).toBe('07:00');
  });
  it('shows a dash for a missing or broken time', () => {
    expect(clockTime(null)).toBe('—');
    expect(clockTime('nonsense')).toBe('—');
  });
  it('still checked in means in and not out', () => {
    const base = { id: '1', assignment_id: 'a', worker_id: 'w', status: 'PRESENT', created_at: '' } as never;
    expect(isStillCheckedIn({ ...(base as object), check_in_at: 'x', check_out_at: null } as never)).toBe(true);
    expect(isStillCheckedIn({ ...(base as object), check_in_at: 'x', check_out_at: 'y' } as never)).toBe(false);
    expect(isStillCheckedIn({ ...(base as object), check_in_at: null } as never)).toBe(false);
  });
  it('range tags give inclusive Berlin days', () => {
    expect(rangeFor('today', '2026-12-11')).toEqual({ from: '2026-12-11', to: '2026-12-11' });
    expect(rangeFor('week', '2026-12-11')).toEqual({ from: '2026-12-05', to: '2026-12-11' });
    expect(rangeFor('week', '2026-03-03')).toEqual({ from: '2026-02-25', to: '2026-03-03' });
    expect(rangeFor('month', '2026-12-11')).toEqual({ from: '2026-12-01', to: '2026-12-11' });
  });
});

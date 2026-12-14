import { isPlaceholder, minutesOf, summarize } from '@/lib/attendance-view';

// Owner 2026-12-14: Attendance showed empty cards saying "Expected".
describe('attendance view rules', () => {
  it('a planned-but-not-started record is a placeholder; anything with a check-in is not', () => {
    expect(isPlaceholder({ status: 'EXPECTED', check_in_at: null })).toBe(true);
    expect(isPlaceholder({ status: 'EXPECTED', check_in_at: '2026-12-14T07:00:00Z' })).toBe(false);
    expect(isPlaceholder({ status: 'ABSENT', check_in_at: null })).toBe(false);
  });

  it('worked minutes prefer the server figure, else in-to-out', () => {
    expect(minutesOf({ status: 'PRESENT', minutes_worked: 450 })).toBe(450);
    expect(minutesOf({ status: 'PRESENT', check_in_at: '2026-12-14T07:00:00Z', check_out_at: '2026-12-14T15:30:00Z' })).toBe(510);
    expect(minutesOf({ status: 'PRESENT', check_in_at: '2026-12-14T07:00:00Z' })).toBeNull();
  });

  it('the 30-day summary counts attended shifts, minutes and late arrivals only in range', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const s = summarize(
      [
        { status: 'PRESENT', check_in_at: '2026-12-13T07:00:00Z', minutes_worked: 480 },
        { status: 'LATE', check_in_at: '2026-12-12T07:20:00Z', minutes_worked: 460, minutes_late: 20 },
        { status: 'PRESENT', check_in_at: '2026-10-01T07:00:00Z', minutes_worked: 480 }, // too old
        { status: 'ABSENT', check_in_at: null },
      ],
      now
    );
    expect(s).toEqual({ shifts: 2, minutes: 940, late: 1 });
  });
});

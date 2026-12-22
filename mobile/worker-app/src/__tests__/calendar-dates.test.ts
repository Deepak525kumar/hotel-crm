import { isoDateInCalendarTimezone, formatDay, formatDate, datesInRange, weekOf, addDays, calendarDateOf } from '@/lib/calendar-dates';

/**
 * GD-18 narrow slice (OD-CAL-04): the mobile "today"/"tomorrow" quick-mark
 * buttons must agree with the backend's Europe/Berlin-anchored "today"
 * (calendar/service.ts todayInCalendarTimezone()), not the device's local
 * timezone -- otherwise a worker near a date boundary could have a "today"
 * mark rejected by the server as a past day, or vice versa.
 */

describe('isoDateInCalendarTimezone', () => {
  it('returns a YYYY-MM-DD string', () => {
    const day = isoDateInCalendarTimezone(0);
    expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('advances by exactly one calendar day for daysFromToday=1', () => {
    const today = isoDateInCalendarTimezone(0);
    const tomorrow = isoDateInCalendarTimezone(1);

    const todayMs = new Date(`${today}T00:00:00.000Z`).getTime();
    const tomorrowMs = new Date(`${tomorrow}T00:00:00.000Z`).getTime();

    expect(tomorrowMs - todayMs).toBe(24 * 60 * 60 * 1000);
  });

  it('is independent of the JS process timezone (matches Europe/Berlin, not local)', () => {
    // Fixed instant: 2026-07-27T23:30:00Z is already 2026-07-28 in
    // Europe/Berlin (UTC+2 in July, DST) but still 2026-07-27 in most
    // timezones west of UTC -- pins that this helper follows Berlin, not the
    // ambient process/device timezone.
    jest.useFakeTimers().setSystemTime(new Date('2026-07-27T23:30:00.000Z'));
    try {
      expect(isoDateInCalendarTimezone(0)).toBe('2026-07-28');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('formatDay', () => {
  // Pinned "now": the year shows only when it is not the current one (owner
  // D25, 2026-12-20), so an unpinned clock would break these on 1 January.
  beforeEach(() => jest.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z') }));
  afterEach(() => jest.useRealTimers());

  // en-US is month-first ("Tue, Jul 28"); D25 rules it out for English.
  it('formats a YYYY-MM-DD string for display without a local-timezone off-by-one', () => {
    expect(formatDay('2026-07-28', 'en-US')).toBe('Tue 28 Jul');
  });

  // 2026-12-18 walk-through: the helper hard-coded en-US, so it disagreed with
  // Schedule ("Wed, 10 Feb") on a British or German phone.
  it("follows the requested locale instead of hard-coding en-US", () => {
    expect(formatDay('2027-02-10', 'en-GB')).toBe('Wed, 10 Feb 2027');
    expect(formatDay('2027-02-10', 'de-DE')).toMatch(/^Mi\.?, 10\. Feb\.? 2027$/);
    expect(formatDay('2026-02-10', 'en-GB')).toBe('Tue 10 Feb');
  });

  // A start date is stored as an instant; it was printed raw
  // ("2026-12-16T11:38:54.796Z") on My details and the manager's Profile.
  it('shows a timestamp as its Berlin calendar day, never the raw ISO string', () => {
    expect(formatDay('2026-12-16T23:30:00.000Z', 'en-GB')).toBe('Thu 17 Dec');
    expect(formatDate('2026-12-16T11:38:54.796Z', 'en-GB')).toBe('16 Dec 2026');
  });

  it('returns unparseable input unchanged rather than "Invalid Date"', () => {
    expect(formatDay('not-a-day')).toBe('not-a-day');
  });
});

describe('datesInRange', () => {
  it('includes both ends', () => {
    expect(datesInRange('2026-08-24', '2026-08-26')).toEqual(['2026-08-24', '2026-08-25', '2026-08-26']);
  });

  it('returns a single day when start equals end', () => {
    expect(datesInRange('2026-08-24', '2026-08-24')).toEqual(['2026-08-24']);
  });

  it('returns nothing when the range is reversed', () => {
    expect(datesInRange('2026-08-26', '2026-08-24')).toEqual([]);
  });

  it('crosses a month boundary', () => {
    expect(datesInRange('2026-08-30', '2026-09-01')).toEqual(['2026-08-30', '2026-08-31', '2026-09-01']);
  });

  // 2028 is a leap year; a naive +1 day over Feb 28 loses the 29th.
  it('crosses a leap day', () => {
    expect(datesInRange('2028-02-28', '2028-03-01')).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });
});

describe('weekOf', () => {
  it('starts the week on Monday', () => {
    // 2026-08-26 is a Wednesday.
    const week = weekOf('2026-08-26');
    expect(week).toHaveLength(7);
    expect(week[0]).toBe('2026-08-24');
    expect(week[6]).toBe('2026-08-30');
  });

  // Sunday is the end of a Monday-based week, not the start of the next one.
  it('treats Sunday as the last day of the same week', () => {
    expect(weekOf('2026-08-30')[0]).toBe('2026-08-24');
  });
});

describe('addDays', () => {
  it('moves forward and backward across a month boundary', () => {
    expect(addDays('2026-08-31', 1)).toBe('2026-09-01');
    expect(addDays('2026-09-01', -1)).toBe('2026-08-31');
  });
});

describe('calendarDateOf', () => {
  // Regression: attendance took `check_in_at.slice(0, 10)`, i.e. the UTC date.
  // From ~22:00 Berlin onward that is the previous day, so a shift checked
  // into just after midnight local displayed as yesterday.
  it('uses the Berlin day, not the UTC day, late in the evening', () => {
    // 2026-08-26T22:30Z is 2026-08-27 00:30 in Berlin (CEST, UTC+2).
    expect(calendarDateOf('2026-08-26T22:30:00.000Z')).toBe('2026-08-27');
  });

  it('agrees with the UTC date during the middle of the day', () => {
    expect(calendarDateOf('2026-08-26T09:00:00.000Z')).toBe('2026-08-26');
  });

  // Winter is UTC+1, so the boundary moves by an hour.
  it('handles the winter offset', () => {
    expect(calendarDateOf('2026-01-15T23:30:00.000Z')).toBe('2026-01-16');
    expect(calendarDateOf('2026-01-15T22:30:00.000Z')).toBe('2026-01-15');
  });
});

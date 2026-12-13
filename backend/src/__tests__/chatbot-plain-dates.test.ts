import { describe, it, expect } from '@jest/globals';
import { plainDate, withPlainDates } from '../modules/chatbot/orchestrator/plain-dates.js';

/**
 * Owner, 2026-12-14: "Cancelled 3 shifts on 2026-12-14" is too technical for
 * staff with little technical exposure. Dates are rewritten for display only.
 */
const NOW = new Date('2026-12-13T20:00:00Z');

describe('plain dates on what Orla shows', () => {
  it('reads like a person says it, in English and German, without this year', () => {
    expect(plainDate('2026-12-14', 'English', NOW)).toBe('Mon 14 Dec');
    expect(plainDate('2026-12-14', 'German', NOW)).toMatch(/^Mo\.? 14\. Dez\.?$/);
    expect(plainDate('2026-12-14', null, NOW)).toBe('Mon 14 Dec');
  });

  it('keeps the year when it is not this year', () => {
    expect(plainDate('2027-01-04', 'English', NOW)).toBe('Mon 4 Jan 2027');
  });

  it('rewrites every date in a reply and leaves ids, times and impossible dates alone', () => {
    expect(withPlainDates('Cancelled 3 shifts on 2026-12-14: Ada (Demo Lindenhof).', 'English', NOW)).toBe(
      'Cancelled 3 shifts on Mon 14 Dec: Ada (Demo Lindenhof).'
    );
    expect(withPlainDates('  Day: 2026-12-14\n', 'English', NOW)).toBe('  Day: Mon 14 Dec\n');
    expect(withPlainDates('id x2026-12-14 and /files/2026-12-14.pdf', 'English', NOW)).toBe(
      'id x2026-12-14 and /files/2026-12-14.pdf'
    );
    expect(withPlainDates('2026-02-31 at 08:00', 'English', NOW)).toBe('2026-02-31 at 08:00');
  });
});

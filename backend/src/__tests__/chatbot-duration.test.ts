import { describe, it, expect } from '@jest/globals';
import { formatMinutes, parseDurationMinutes } from '../modules/chatbot/tools/duration.js';

// Owner, 2026-12-15: a manager tells Orla how long a room takes in their own
// words. Parsed in code so "half an hour" can never become 50 or 0.5.
describe('parseDurationMinutes', () => {
  it.each([
    ['half an hour', 30],
    ['each room takes half an hour', 30],
    ['30 minutes', 30],
    ['45 min', 45],
    ['45min', 45],
    ['45', 45],
    ['1 hour', 60],
    ['an hour', 60],
    ['1h', 60],
    ['1.5 hours', 90],
    ['1,5 Std', 90],
    ['1h 15', 75],
    ['1 hour 15 minutes', 75],
    ['an hour and a half', 90],
    ['eine halbe Stunde', 30],
    ['jedes Zimmer eine halbe Stunde', 30],
    ['40 Minuten', 40],
    ['dreiviertel Stunde', 45],
    ['quarter of an hour', 15],
    ['zwanzig Minuten', 20],
    ['2 Stunden', 120],
  ])('"%s" -> %i', (text, minutes) => {
    expect(parseDurationMinutes(text)).toBe(minutes);
  });

  it.each(['', 'quickly', 'minutes', 'not long', '0', '30 45'])('refuses to guess "%s"', (text) => {
    expect(parseDurationMinutes(text)).toBeNull();
  });
});

describe('formatMinutes', () => {
  it.each([[30, '30 min'], [60, '1h'], [150, '2h 30m'], [480, '8h']])('%i -> %s', (m, s) => {
    expect(formatMinutes(m)).toBe(s);
  });
});

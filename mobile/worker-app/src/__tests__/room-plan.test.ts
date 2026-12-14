import { elapsedMinutes, formatMinutes, idealOf, timeTone } from '@/lib/room-plan';

// Twin of frontend/__tests__/room-plan.test.ts for the numbers a worker sees.
it('formats minutes like the web and Orla', () => {
  expect(formatMinutes(150)).toBe('2h 30m');
  expect(formatMinutes(45)).toBe('45m');
});
it('falls back to the hotel default when an older API sends no ideal time', () => {
  expect(idealOf({ ideal_minutes: undefined })).toBe(30);
  expect(idealOf({ ideal_minutes: 45 })).toBe(45);
});
it('timer: whole minutes since start, amber only past the ideal', () => {
  const now = Date.parse('2026-12-15T10:31:30Z');
  expect(elapsedMinutes('2026-12-15T10:00:00Z', now)).toBe(31);
  expect(elapsedMinutes(null, now)).toBeNull();
  expect(timeTone(30, 30)).toBe('ok');
  expect(timeTone(31, 30)).toBe('over');
});

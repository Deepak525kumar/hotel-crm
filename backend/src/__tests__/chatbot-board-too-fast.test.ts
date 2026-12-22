import { describe, expect, it } from '@jest/globals';
import { boardSummaryTool } from '../modules/chatbot/tools/definitions/housekeeping.tools.js';
import { withReplyLanguage } from '../modules/chatbot/i18n/replies.js';

/**
 * Owner D10/D23 (2026-12-20): a clean done in under a quarter of the ideal
 * time is accepted and paid, but flagged. The board's `too_fast` reaches the
 * manager board in the apps and on the web; Orla's board answer must say it
 * too, or a manager who asks instead of looking never hears it.
 */
const room = (number: string, over: object = {}) => ({
  number, occupancy: 'DEPARTURE', cleaning_status: 'INSPECTION', cleaned_by: { id: 'w1', name: 'Mila Brandt' },
  cleaning_started_at: '2026-12-20T08:00:00Z', cleaning_finished_at: '2026-12-20T08:04:00Z',
  assigned_to: null, ideal_minutes: 30, actual_minutes: 4, too_fast: false, ...over,
});
const raw = (room_: string | null) => ({
  hotel: 'Hotel Alder', day: '2026-12-20', room: room_, focus: null,
  floors: [{
    name: '1. OG',
    counts: { departures: 2, stayovers: 0, arrivals: 0, unclean: 0, inspection: 2, not_set: 0 },
    rooms: [room('101', { too_fast: true }), room('102', { actual_minutes: 25, cleaning_finished_at: '2026-12-20T08:25:00Z' })],
  }],
});
const summarize = (r: unknown) => boardSummaryTool.compress!(r, { lang: 'en' } as never).summary;

describe('Orla board answer: too-fast cleans', () => {
  it('names the too-fast rooms on the day overview, and only those', () => {
    const s = summarize(raw(null));
    expect(s).toMatch(/Very fast .*: 101\./);
    expect(s).not.toMatch(/Very fast .*102/);
  });

  it('flags one room when asked about it, and says nothing for a normal clean', () => {
    expect(summarize(raw('101'))).toMatch(/Very fast/);
    expect(summarize(raw('102'))).not.toMatch(/Very fast/);
  });

  it('says it in German in a German turn', () => {
    const s = withReplyLanguage('de', () => summarize(raw('101')));
    expect(s).toMatch(/Sehr schnell/);
  });
});

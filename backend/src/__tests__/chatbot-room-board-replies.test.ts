/**
 * Review fixes 2026-12-14: what Orla says about the room board.
 *
 * - my_rooms_today listed a room a checker had sent back as "Finished today",
 *   so a cleaner asking "do I have rework?" was told the room was done.
 * - board_summary printed a finish time in UTC, an hour off for a manager
 *   in Germany, and did not say how long the room took.
 * - list_mine showed a rework task as if it were a shift to turn up for.
 *
 * These are compress() tests: the tools render their own replies in code.
 */
import { myRoomsTodayTool } from '../modules/chatbot/tools/definitions/housekeeping-worker.tools.js';
import { boardSummaryTool } from '../modules/chatbot/tools/definitions/housekeeping.tools.js';
import { listMyAssignments } from '../modules/chatbot/tools/definitions/self-service.tools.js';

describe('Orla replies about the room board', () => {
  it('my_rooms_today lists a sent-back room as rework, not as finished', () => {
    const out = myRoomsTodayTool.compress!({
      hotel: 'Hotel Muster',
      cleaning: [],
      finished: ['101'],
      rework: ['214'],
      open_count: 0,
      next: [],
    });
    expect(out.summary).toContain('Sent back for rework: 214');
    expect(out.summary).not.toMatch(/Finished today:[^.]*214/);
    expect(out.data).toMatchObject({ rework: ['214'], finished: ['101'] });
  });

  it('board_summary gives the finish time in Berlin time and how long it took', () => {
    const out = boardSummaryTool.compress!({
      hotel: 'Hotel Muster',
      day: '2026-12-14',
      room: '214',
      floors: [
        {
          name: '2. OG',
          counts: { departures: 1, stayovers: 0, arrivals: 0, unclean: 0, inspection: 1, not_set: 0 },
          rooms: [
            {
              number: '214',
              occupancy: 'DEPARTURE',
              cleaning_status: 'INSPECTION',
              cleaned_by: { name: 'Ada Beispiel' },
              // 09:00Z-09:25Z in December is 10:00-10:25 in Berlin (CET).
              cleaning_started_at: '2026-12-14T09:00:00.000Z',
              cleaning_finished_at: '2026-12-14T09:25:00.000Z',
            },
          ],
        },
      ],
    });
    expect(out.summary).toContain('finished 10:25');
    expect(out.summary).toContain('took 25 min');
    expect(out.summary).not.toContain('UTC');
  });

  it('list_mine shows a rework task as rework, not as a shift', () => {
    const out = listMyAssignments.compress!([
      { day: '2026-12-15', shift_start_time: '08:00', shift_end_time: '16:00', hotel: { name: 'Hotel Muster' }, status: 'CONFIRMED', rework_of_assignment_id: null },
      { day: '2026-12-14', shift_start_time: null, shift_end_time: null, hotel: { name: 'Hotel Muster' }, status: 'IN_PROGRESS', rework_of_assignment_id: 'a1' },
    ]);
    expect(out.summary).toContain('2026-12-15 08:00-16:00 at Hotel Muster');
    expect(out.summary).toContain('2026-12-14 rework task at Hotel Muster');
  });
});

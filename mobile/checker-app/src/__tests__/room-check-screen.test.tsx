import { describe, it, expect, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';

/**
 * Reported 2026-12-14: "Maximum update depth exceeded" as soon as a checker
 * opened a room. findRoomDay returns a fresh { room, floor } wrapper every
 * render, and an effect keyed on it called setState, forever. The board here
 * is ONE object returned on every render, exactly as SWR returns its cache.
 * The first render did not loop (state started as that same wrapper); the
 * second one -- any tick, keystroke or poll -- did.
 */
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() }),
  useLocalSearchParams: () => ({ roomDayId: 'rd-214' }),
  Link: () => null,
}));
const board = {
  hotel: { id: 'h1', name: 'Hotel Lindenhof' },
  hotels: [],
  day: '2026-12-14',
  floors: [
    {
      id: 'f2',
      name: '2. OG',
      counts: { departures: 1, stayovers: 0, arrivals: 0, unclean: 0, inspection: 1, not_set: 0 },
      rooms: [
        {
          room_id: 'r-214', room_day_id: 'rd-214', number: '214', kind: 'ROOM', occupancy: 'DEPARTURE',
          cleaning_status: 'INSPECTION', from_typed_log: false, cleaned_by: { id: 'w1', name: 'Ada Beispiel' },
          cleaning_started_at: '2026-12-14T08:00:00Z', cleaning_finished_at: '2026-12-14T08:25:00Z',
          room_log_id: 'l1', mine: false, note: null, rework_assignment_id: null,
        },
      ],
    },
  ],
};
const mockHookValue = { mode: 'board', board, refresh: jest.fn(), retry: jest.fn() };
jest.mock('@/hooks/use-inspection-board', () => ({ useInspectionBoard: () => mockHookValue }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const RoomCheckScreen = require('@/app/inspection/room/[roomDayId]').default;

describe('Room check screen', () => {
  it('opens a room without an update loop', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const s = await render(<RoomCheckScreen />);
    expect(s.getAllByText(/214/).length).toBeGreaterThan(0);
    // The first render is safe (state starts as the same object). Any later
    // render -- a ticked box, a keystroke, the board's poll -- started the
    // loop, so render again.
    await s.rerender(<RoomCheckScreen />);
    const loops = errors.mock.calls.filter((c) => String(c[0]).includes('Maximum update depth'));
    expect(loops).toHaveLength(0);
    errors.mockRestore();
  });
});

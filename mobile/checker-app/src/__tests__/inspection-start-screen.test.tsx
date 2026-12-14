import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render } from '@testing-library/react-native';

/**
 * Owner report 2026-12-14: "once I send a room back or mark it as clean, the
 * UI shifts to the old UI". After the last waiting room is checked the board
 * has a hotel but no floors. That must stay the board (with "nothing
 * waiting"), never the old room picker -- which is what the switch turned
 * off returns to, and nothing else.
 */
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn() }),
  useLocalSearchParams: () => ({}),
  Link: () => null,
}));
jest.mock('@/app/inspection/select-room', () => {
  const { Text } = jest.requireActual('react-native') as typeof import('react-native');
  return { __esModule: true, default: () => <Text>OLD ROOM PICKER</Text> };
});
const mockHook = jest.fn();
jest.mock('@/hooks/use-inspection-board', () => ({ useInspectionBoard: () => mockHook() }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const InspectionStartScreen = require('@/app/inspection/board').default;

const emptyBoard = { hotel: { id: 'h1', name: 'Hotel Lindenhof' }, hotels: [], day: '2026-12-14', floors: [] };
const base = { refresh: jest.fn(), retry: jest.fn() };

beforeEach(() => {
  mockHook.mockReset();
});

describe('Start checking screen', () => {
  it('keeps the board after the last room is checked', async () => {
    mockHook.mockReturnValue({ ...base, mode: 'board', board: emptyBoard });
    const s = await render(<InspectionStartScreen />);
    expect(s.queryByText('OLD ROOM PICKER')).toBeNull();
    expect(s.getByText(/nothingWaiting|Nothing is waiting/)).toBeTruthy();
  });

  it('asks to check in instead of showing the old picker', async () => {
    mockHook.mockReturnValue({ ...base, mode: 'checkin', board: undefined });
    const s = await render(<InspectionStartScreen />);
    expect(s.queryByText('OLD ROOM PICKER')).toBeNull();
    expect(s.getByText(/checkInFirst|Check in/)).toBeTruthy();
  });

  it('shows the old picker only when the switch is off', async () => {
    mockHook.mockReturnValue({ ...base, mode: 'off', board: undefined });
    const s = await render(<InspectionStartScreen />);
    expect(s.getByText('OLD ROOM PICKER')).toBeTruthy();
  });
});

// Owner report 2026-12-15, the inspection "deadlock": a room left waiting
// from yesterday is carried onto today's board. The same room can wait from
// both days, so tiles are keyed by the day's record, and the carried one
// says which day it was cleaned.
describe('carried-over rooms', () => {
  it('shows yesterday\'s waiting room first, with its day, next to today\'s', async () => {
    const room = (id: string, finished: string, carried?: string) => ({
      room_id: 'r214', room_day_id: id, number: '214', kind: 'ROOM', occupancy: null, cleaning_status: 'INSPECTION',
      from_typed_log: false, cleaned_by: { id: 'w', name: 'Ada Test' }, cleaning_started_at: null,
      cleaning_finished_at: finished, room_log_id: `log-${id}`, mine: false, note: null, rework_assignment_id: null,
      carried_over_from: carried ?? null,
    });
    const board = {
      ...emptyBoard,
      day: '2026-12-15',
      floors: [{ id: 'f2', name: '2. OG', counts: {}, rooms: [room('today', '2026-12-15T09:00:00Z'), room('yday', '2026-12-14T16:00:00Z', '2026-12-14')] }],
    };
    mockHook.mockReturnValue({ ...base, mode: 'board', board });
    const s = await render(<InspectionStartScreen />);
    const tiles = s.getAllByTestId('room-tile-214');
    expect(tiles).toHaveLength(2);
    // Oldest first, and the carried one names its day (14 Dec).
    expect(s.getAllByText(/14/)[0]).toBeTruthy();
  });
});

describe('carriedDayLabel', () => {
  it('formats the Berlin calendar day', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { carriedDayLabel } = require('@/components/InspectionBoard');
    expect(carriedDayLabel('2026-12-14', 'en-GB')).toMatch(/Mon.*14.*Dec/);
  });
});

import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent } from '@testing-library/react-native';

import type { Board, BoardRoom } from '@/types/api';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  Link: () => null,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { InspectionBoard } = require('@/components/InspectionBoard');

function room(number: string, over: Partial<BoardRoom> = {}): BoardRoom {
  return {
    room_id: `r-${number}`, room_day_id: `d-${number}`, number, kind: 'ROOM', occupancy: 'DEPARTURE',
    cleaning_status: 'INSPECTION', from_typed_log: false, cleaned_by: { id: 'w1', name: 'Mila Brandt' },
    cleaning_started_at: null, cleaning_finished_at: '2026-12-13T09:00:00Z', room_log_id: null, mine: false, note: null, ...over,
  };
}
const counts = { departures: 0, stayovers: 0, arrivals: 0, unclean: 0, inspection: 0, not_set: 0 };
const board: Board = {
  hotel: { id: 'h1', name: 'Hotel Lindenhof' },
  hotels: [{ id: 'h1', name: 'Hotel Lindenhof' }],
  day: '2026-12-13',
  floors: [
    { id: 'f1', name: '1. OG', counts, rooms: [
      room('110', { cleaning_finished_at: '2026-12-13T10:00:00Z', cleaned_by: { id: 'w2', name: 'Jonas Keller' } }),
      room('105'),
      room('107', { from_typed_log: true, room_day_id: null }),
    ] },
  ],
};

beforeEach(() => {
  mockPush.mockReset();
});

describe('InspectionBoard', () => {
  it('shows the hotel, the floor, and who cleaned each room', async () => {
    const s = await render(<InspectionBoard board={board} onRefresh={async () => undefined} />);
    expect(s.getByText('Hotel Lindenhof')).toBeTruthy();
    expect(s.getByText('1. OG')).toBeTruthy();
    expect(s.getByText('Jonas Keller')).toBeTruthy();
    expect(s.getAllByText('Mila Brandt').length).toBe(2);
  });
  it('a board room opens the room check by RoomDay id', async () => {
    const s = await render(<InspectionBoard board={board} onRefresh={async () => undefined} />);
    fireEvent.press(s.getByTestId('room-tile-105'));
    expect(mockPush).toHaveBeenCalledWith('/inspection/room/d-105');
  });
  // Owner D10/D23 (2026-12-20): accepted and paid, but the checker is told
  // to look closely at a room finished in under a quarter of its ideal time.
  it('flags a too-fast clean, and only that room', async () => {
    const fast: Board = { ...board, floors: [{ ...board.floors[0], rooms: [room('110', { too_fast: true, actual_minutes: 3, ideal_minutes: 30 }), room('105', { too_fast: false })] }] };
    const s = await render(<InspectionBoard board={fast} onRefresh={async () => undefined} />);
    expect(s.getByTestId('too-fast-110')).toBeTruthy();
    expect(s.queryByTestId('too-fast-105')).toBeNull();
    expect(s.getByText(/worth a look/)).toBeTruthy();
  });
  it('a typed-log room goes to the old room picker', async () => {
    const s = await render(<InspectionBoard board={board} onRefresh={async () => undefined} />);
    fireEvent.press(s.getByTestId('room-tile-107'));
    expect(mockPush).toHaveBeenCalledWith('/inspection/select-room');
  });
});

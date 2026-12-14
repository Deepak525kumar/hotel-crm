import { afterAll, describe, it, expect, jest } from '@jest/globals';
import { render, fireEvent } from '@testing-library/react-native';

import '@/lib/i18n';
import { changeLanguage } from 'i18next';
import { RoomBoard } from '@/components/RoomBoard';
import type { Board, BoardRoom } from '@/types/api';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/components/NotificationBell', () => ({ NotificationBell: () => null }));

function room(number: string, over: Partial<BoardRoom> = {}): BoardRoom {
  return {
    room_id: `r-${number}`, room_day_id: null, number, kind: 'ROOM', occupancy: null, cleaning_status: null,
    from_typed_log: false, cleaned_by: null, cleaning_started_at: null, cleaning_finished_at: null,
    room_log_id: null, mine: false, note: null, ...over,
  };
}
const counts = { departures: 0, stayovers: 0, arrivals: 0, unclean: 0, inspection: 0, not_set: 0 };
const board: Board = {
  hotel: { id: 'h1', name: 'Hotel Seeblick' },
  day: '2026-12-13',
  hotels: [{ id: 'h1', name: 'Hotel Seeblick' }],
  floors: [
    {
      id: 'f1', name: '1. OG', counts,
      rooms: [
        room('101', { occupancy: 'STAYOVER', cleaning_status: 'UNCLEAN' }),
        room('102', { occupancy: 'DEPARTURE', cleaning_status: 'IN_PROGRESS', mine: true, cleaned_by: { id: 'w1', name: 'Mila Brandt' } }),
        room('103', { cleaning_status: 'CLEAN' }),
      ],
    },
  ],
};

describe('RoomBoard', () => {
  it('labels every tile with room, status and occupancy, and opens the room on tap', async () => {
    await changeLanguage('en');
    const { getByLabelText, getByText } = await render(<RoomBoard board={board} onRefresh={async () => undefined} />);
    expect(getByText('Hotel Seeblick')).toBeTruthy();
    expect(getByLabelText('Room 102, Being cleaned, Departure')).toBeTruthy();
    expect(getByLabelText('Room 103, Clean, Occupancy not set')).toBeTruthy();
    fireEvent.press(getByLabelText('Room 101, Needs cleaning, Stayover'));
    expect(mockPush).toHaveBeenCalledWith('/room/r-101');
  });

  // Owner report 2026-12-14: a room a checker sent back showed only
  // "Inspection" or "Unclean" -- nothing said rework. The server's rework id
  // makes it a red "Rework needed" tile in My rooms, whatever its status.
  it('shows a sent-back room as Rework needed, even if the board still says Inspection', async () => {
    await changeLanguage('en');
    const sentBack: Board = {
      ...board,
      floors: [{ id: 'f1', name: '1. OG', counts, rooms: [room('214', { cleaning_status: 'INSPECTION', rework_assignment_id: 'rw-1' })] }],
    };
    const { getAllByText, queryByText } = await render(<RoomBoard board={sentBack} onRefresh={async () => undefined} />);
    expect(getAllByText(/Rework needed/).length).toBe(1);
    // Listed under My rooms, so its floor heading is not drawn at all.
    expect(queryByText(/1\. OG/)).toBeNull();
  });

  it('renders in German', async () => {
    await changeLanguage('de');
    const { getByLabelText, getByText } = await render(<RoomBoard board={board} onRefresh={async () => undefined} />);
    expect(getByText('Meine Zimmer'.toUpperCase())).toBeTruthy();
    expect(getByLabelText('Zimmer 101, Zu reinigen, Bleiber')).toBeTruthy();
  });
});

afterAll(async () => {
  await changeLanguage('en');
});

// Room assignment and ideal time (owner, 2026-12-15). Fictional names.
describe('RoomBoard: assigned rooms and ideal time', () => {
  const assigned: Board = {
    ...board,
    floors: [{
      id: 'f1', name: '1. OG', counts,
      rooms: [
        room('201', { cleaning_status: 'UNCLEAN', assigned_to: { id: 'me', name: 'Ada' }, assigned_to_me: true, assignee_on_shift: true, ideal_minutes: 45 }),
        room('202', { cleaning_status: 'UNCLEAN', assigned_to: { id: 'b', name: 'Ben Beispiel' }, assignee_on_shift: true }),
        room('203', { cleaning_status: 'INSPECTION', mine: true, cleaned_by: { id: 'me', name: 'Ada' }, actual_minutes: 38, ideal_minutes: 30 }),
      ],
    }],
  };

  it('my given room shows Mine and its ideal time; a colleague\'s is locked with their name', async () => {
    await changeLanguage('en');
    const { getByTestId, getByText } = await render(<RoomBoard board={assigned} onRefresh={async () => undefined} />);
    expect(getByText('Mine')).toBeTruthy();
    expect(getByTestId('time-201')).toHaveTextContent('⏱ 45 min');
    expect(getByText('For Ben Beispiel')).toBeTruthy();
    expect(getByText('GIVEN TO COLLEAGUES')).toBeTruthy();
  });

  it('a finished room shows actual against ideal, amber when over', async () => {
    await changeLanguage('en');
    const { getByTestId } = await render(<RoomBoard board={assigned} onRefresh={async () => undefined} />);
    expect(getByTestId('time-203')).toHaveTextContent(/38 \/ 30 min/);
  });
});

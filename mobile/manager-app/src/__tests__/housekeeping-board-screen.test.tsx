import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SWRConfig } from 'swr';

import { ToastProvider, api } from '@hotel-crm/mobile-shared';

import Housekeeping from '@/app/housekeeping';
import { LAUNCHER_CLEARANCE } from '@/components/ChatLauncher';
import { todayInBerlin } from '@/lib/today';

/**
 * Owner 2026-12-14: the manager's room board looks like the worker/checker
 * board (tiles by floor, status colours, cleaner, time taken), and Orla no
 * longer covers its Save bar.
 */
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useSegments: () => [],
  useLocalSearchParams: () => ({}),
}));

const day = todayInBerlin();
const counts = { departures: 0, stayovers: 0, arrivals: 0, unclean: 1, inspection: 0, not_set: 0 };
const room = (number: string, over: object = {}) => ({
  room_id: `r-${number}`, room_day_id: null, number, kind: 'ROOM', occupancy: null, cleaning_status: null,
  from_typed_log: false, cleaned_by: null, cleaning_started_at: null, cleaning_finished_at: null,
  room_log_id: null, mine: false, note: null, rework_assignment_id: null, ...over,
});
const BOARD = {
  hotel: { id: 'h1', name: 'Hotel Alder' },
  hotels: [{ id: 'h1', name: 'Hotel Alder' }],
  day,
  floors: [
    {
      id: 'f1', name: '1. OG', counts,
      rooms: [
        room('101', { cleaning_status: 'UNCLEAN', occupancy: 'DEPARTURE' }),
        room('102', {
          cleaning_status: 'CLEAN', cleaned_by: { id: 'w1', name: 'Mila Brandt' },
          cleaning_started_at: `${day}T08:00:00Z`, cleaning_finished_at: `${day}T08:24:00Z`,
        }),
      ],
    },
  ],
};

async function renderBoard(board: object = BOARD) {
  jest.spyOn(api.housekeeping, 'board').mockResolvedValue(board as never);
  await render(
    <SafeAreaProvider
      initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}
    >
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <ToastProvider>
          <Housekeeping />
        </ToastProvider>
      </SWRConfig>
    </SafeAreaProvider>
  );
  await screen.findByTestId('room-tile-101');
}

afterEach(() => jest.restoreAllMocks());

describe('manager room board', () => {
  it('draws rooms as tiles with who cleaned them and how long it took', async () => {
    await renderBoard();
    expect(screen.getByTestId('room-tile-102')).toBeTruthy();
    expect(screen.getByText('Mila Brandt')).toBeTruthy();
    expect(screen.getByText(/24/)).toBeTruthy();
  });

  // Owner D10/D23 (2026-12-20): a clean done in under a quarter of the ideal
  // time is accepted and paid, but the manager sees it flagged.
  it('flags a too-fast clean on its tile and in its sheet, and only that room', async () => {
    const fast = {
      ...BOARD,
      floors: [{ ...BOARD.floors[0], rooms: [BOARD.floors[0].rooms[0], { ...BOARD.floors[0].rooms[1], actual_minutes: 4, ideal_minutes: 30, too_fast: true }] }],
    };
    await renderBoard(fast);
    expect(screen.getByTestId('too-fast-102')).toBeTruthy();
    expect(screen.queryByTestId('too-fast-101')).toBeNull();
    fireEvent.press(screen.getByTestId('room-tile-102'));
    await waitFor(() => expect(screen.getAllByText(/worth a look/)).toHaveLength(2));
  });

  it('tapping a tile sets that room only, and Save sends exactly that change', async () => {
    await renderBoard();
    const save = jest.spyOn(api.housekeeping, 'setOccupancy').mockResolvedValue({ updated: 1, marked_unclean: 0, unknown: [] } as never);
    await fireEvent.press(screen.getByTestId('room-tile-102'));
    await fireEvent.press(screen.getByRole('radio', { name: /STAYOVER|Stayover/ }));
    await fireEvent.press(screen.getByText(/saveOccupancy|Save/));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0][0]).toMatchObject({ hotel_id: 'h1', day, rooms: [{ room: '102', occupancy: 'STAYOVER' }] });
  });

  it('keeps the Save bar above the Orla button', async () => {
    await renderBoard();
    await fireEvent.press(screen.getByTestId('room-tile-101'));
    await fireEvent.press(screen.getByRole('radio', { name: /VACANT|Vacant/ }));
    const bar = screen.getByText(/saveOccupancy|Save/);
    type Node = { props: { style?: unknown }; parent: Node | null };
    let node: Node | null = bar as unknown as Node;
    let pad = 0;
    while (node && !pad) {
      const style = StyleSheet.flatten(node.props.style as never) as { paddingBottom?: number } | undefined;
      pad = style?.paddingBottom ?? 0;
      node = node.parent;
    }
    expect(pad).toBeGreaterThanOrEqual(LAUNCHER_CLEARANCE);
  });
});

// Room assignment and ideal time (owner, 2026-12-15). Fictional names.
describe('room assignment', () => {
  const ASSIGNED = {
    ...BOARD,
    staff: [{ id: 'w1', name: 'Ada Beispiel' }, { id: 'w2', name: 'Ben Beispiel' }],
    floors: [{
      ...BOARD.floors[0]!,
      rooms: [
        room('101', { cleaning_status: 'UNCLEAN', assigned_to: { id: 'w1', name: 'Ada Beispiel' }, assignee_on_shift: true, ideal_minutes: 45 }),
        room('102', { cleaning_status: 'UNCLEAN', ideal_minutes: 30 }),
      ],
    }],
  };
  async function renderAssigned() {
    jest.spyOn(api.housekeeping, 'board').mockResolvedValue(ASSIGNED as never);
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <ToastProvider>
            <Housekeeping />
          </ToastProvider>
        </SWRConfig>
      </SafeAreaProvider>
    );
    await screen.findByTestId('room-tile-101');
  }

  it('tiles show who has the room and its ideal time; the load card sums it per cleaner', async () => {
    await renderAssigned();
    expect(screen.getByTestId('assignee-101')).toHaveTextContent(/Ada Beispiel/);
    expect(screen.getByTestId('assignee-102')).toHaveTextContent(/Open/);
    expect(screen.getByTestId('room-tile-101')).toHaveTextContent(/45 min/);
    expect(screen.getByTestId('load-w1')).toHaveTextContent(/Rooms: 1 · 45m · done: 0/);
    expect(screen.getByText('Still to clean and not given out: 1')).toBeTruthy();
  });

  it('gives a room to a cleaner from its sheet, then reloads from the server', async () => {
    await renderAssigned();
    const assign = jest.spyOn(api.housekeeping, 'assignRooms').mockResolvedValue({ day, worker: { id: 'w2', name: 'Ben Beispiel' }, action: 'assign', assigned: ['102'], skipped: [], unknown: [] } as never);
    await fireEvent.press(screen.getByTestId('room-tile-102'));
    await fireEvent.press(screen.getByTestId('assign-w2'));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(expect.objectContaining({ hotel_id: 'h1', rooms: ['102'], worker_id: 'w2', action: 'assign' })));
    await waitFor(() => expect((api.housekeeping.board as jest.Mock).mock.calls.length).toBeGreaterThan(1));
  });

  it('a started room cannot be moved from its sheet', async () => {
    const started = { ...ASSIGNED, floors: [{ ...ASSIGNED.floors[0]!, rooms: [room('101', { cleaning_status: 'IN_PROGRESS', cleaned_by: { id: 'w2', name: 'Ben Beispiel' } })] }] };
    jest.spyOn(api.housekeeping, 'board').mockResolvedValue(started as never);
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><ToastProvider><Housekeeping /></ToastProvider></SWRConfig>
      </SafeAreaProvider>
    );
    await fireEvent.press(await screen.findByTestId('room-tile-101'));
    expect(screen.getByText(/already started/)).toBeTruthy();
    expect(screen.queryByTestId('assign-w1')).toBeNull();
  });

  it('the "not given out" filter shows only rooms nobody has', async () => {
    await renderAssigned();
    await fireEvent.press(screen.getByTestId('filter-unassigned'));
    expect(screen.queryByTestId('room-tile-101')).toBeNull();
    expect(screen.getByTestId('room-tile-102')).toBeTruthy();
  });

  it('multi-select: picks rooms and sets their minutes at once', async () => {
    await renderAssigned();
    const minutes = jest.spyOn(api.housekeeping, 'setRoomMinutes').mockResolvedValue({ minutes: 40, rooms_updated: 2, default_updated: false, unknown: [] } as never);
    await fireEvent.press(screen.getByText('Select rooms'));
    await fireEvent.press(screen.getByTestId('room-tile-101'));
    await fireEvent.press(screen.getByTestId('room-tile-102'));
    expect(screen.getByText('Selected: 2')).toBeTruthy();
    const inputs = screen.getAllByLabelText('Ideal minutes');
    await fireEvent.changeText(inputs[inputs.length - 1]!, '40');
    await fireEvent.press(screen.getByText('Set minutes'));
    await waitFor(() => expect(minutes).toHaveBeenCalledWith({ hotel_id: 'h1', minutes: 40, rooms: ['101', '102'] }));
  });
  // 2026-12-16 parity pass: the web board could change the hotel default and
  // set every room at once; the app could not, so a manager on a phone had no
  // way to change the time earned time falls back to.
  it('saves the hotel default minutes, and can apply them to every room', async () => {
    await renderAssigned();
    const minutes = jest.spyOn(api.housekeeping, 'setRoomMinutes').mockResolvedValue({ minutes: 25, rooms_updated: 12, default_updated: true, unknown: [] } as never);
    await fireEvent.press(screen.getByText('Select rooms'));
    await fireEvent.changeText(screen.getByLabelText('Default minutes per room'), '25');
    await fireEvent.press(screen.getByText('Save default'));
    await waitFor(() => expect(minutes).toHaveBeenCalledWith({ hotel_id: 'h1', minutes: 25, as_default: true }));
    await fireEvent.changeText(screen.getByLabelText('Default minutes per room'), '25');
    await fireEvent.press(screen.getByText('Set for all rooms'));
    await waitFor(() => expect(minutes).toHaveBeenCalledWith({ hotel_id: 'h1', minutes: 25, all_rooms: true }));
  });

  it('refuses a default outside 1-600 minutes', async () => {
    await renderAssigned();
    const minutes = jest.spyOn(api.housekeeping, 'setRoomMinutes');
    await fireEvent.press(screen.getByText('Select rooms'));
    await fireEvent.changeText(screen.getByLabelText('Default minutes per room'), '0');
    await fireEvent.press(screen.getByText('Save default'));
    expect(minutes).not.toHaveBeenCalled();
  });
});

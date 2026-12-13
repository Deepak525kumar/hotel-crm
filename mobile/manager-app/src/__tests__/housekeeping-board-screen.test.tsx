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

async function renderBoard() {
  jest.spyOn(api.housekeeping, 'board').mockResolvedValue(BOARD as never);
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

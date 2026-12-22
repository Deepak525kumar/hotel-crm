import type { ReactElement } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SWRConfig } from 'swr';

import { BottomTabInset, ToastProvider, api, useAuthStore } from '@hotel-crm/mobile-shared';

import Home from '@/app/(app)/index';
import Housekeeping from '@/app/housekeeping';
import Leaderboard from '@/app/leaderboard';
import { LAUNCHER_CLEARANCE } from '@/components/ChatLauncher';
import { HotelDayList } from '@/components/home/HotelDayList';
import { HotelPicker } from '@/components/HotelPicker';
import { todayInBerlin } from '@/lib/today';
import type { HotelDay } from '@/lib/dashboard';

/**
 * Audit 2026-12-20, four UI findings:
 *  - MA-8 / RM-A13: the floating Orla button covered the end of scroll content.
 *  - MA-6: the collapsed hotel card did not show the hotel name.
 *  - RM-A3: the scope chip did not explain itself; "All" did not say how many hotels.
 *  - RM-A4: the room board showed two "Choose a hotel" controls for an RM.
 */

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useRouter: () => mockRouter,
  useSegments: () => [],
  useLocalSearchParams: () => ({}),
}));

const HOTELS = [
  { id: 'h1', name: 'Hotel Alder', city: 'Hamburg', is_active: true },
  { id: 'h2', name: 'Hotel Birke', city: 'Berlin', is_active: true },
  { id: 'h3', name: 'Hotel Cedar', city: 'Köln', is_active: true },
];

const RM = {
  id: 'u-rm',
  role: 'regional_manager',
  permissions: [],
  scope_hotel_id: null,
  scope_hotel_group_id: 'g-1',
};

const safeArea = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function wrap(node: ReactElement) {
  return (
    <SafeAreaProvider initialMetrics={safeArea}>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <ToastProvider>{node}</ToastProvider>
      </SWRConfig>
    </SafeAreaProvider>
  );
}

// The scroll view's own content style, found from a row it contains.
function contentPaddingBottom(anchor: string): number {
  type Node = { props: { contentContainerStyle?: unknown }; parent: Node | null };
  let node = screen.getByText(anchor) as unknown as Node | null;
  while (node && node.props.contentContainerStyle === undefined) node = node.parent;
  if (!node) throw new Error('no ScrollView above ' + anchor);
  return (StyleSheet.flatten(node.props.contentContainerStyle as never) as { paddingBottom?: number }).paddingBottom as number;
}

afterEach(() => jest.restoreAllMocks());

describe('MA-8 / RM-A13: scroll content clears the floating Orla button', () => {
  it('Leaderboard reserves the launcher clearance under its last row', async () => {
    useAuthStore.setState({ user: RM } as never);
    jest.spyOn(api.crm, 'hotels').mockResolvedValue(HOTELS as never);
    jest.spyOn(api.analytics, 'leaderboard').mockResolvedValue([
      { worker_id: 'w1', name: 'Ana', position: 1, completed_tasks: 1, total_tasks: 1, average_rating: 4, rating_tier: null },
    ] as never);
    await render(wrap(<Leaderboard />));
    await screen.findByText('Ana');
    expect(contentPaddingBottom('Ana')).toBe(LAUNCHER_CLEARANCE);
  });
});

describe('MA-6: the collapsed hotel card names its hotel', () => {
  it('shows the hotel name with a layout that cannot squeeze it out', async () => {
    const day: HotelDay = {
      hotelId: 'h1',
      hotelName: 'Demo Alsterhof',
      people: [],
      counts: { scheduled: 0, checkedIn: 0, absent: 0, notYetIn: 0 },
    };
    // Tomorrow (not live) starts collapsed.
    await render(<HotelDayList days={[day]} live={false} />);
    const name = screen.getByText(/Demo Alsterhof/);
    expect(StyleSheet.flatten(name.props.style)).not.toHaveProperty('flex');
  });
});

describe('RM-A3: the scope chip is the scope picker and "All" counts hotels', () => {
  it('labels the picker with its scope and counts the hotels under All', async () => {
    jest.spyOn(api.crm, 'hotels').mockResolvedValue(HOTELS as never);
    await render(
      wrap(
        <HotelPicker
          scope={{ kind: 'group', hotelGroupId: 'g-1' }}
          value={null}
          onChange={jest.fn()}
        />
      )
    );
    await screen.findByText('All (3)');
    expect(screen.getByText('Scope: Hotel groups')).toBeTruthy();
  });

  it('shows the picker, not a bare scope chip, on Home for a regional manager', async () => {
    useAuthStore.setState({ user: RM } as never);
    jest.spyOn(api.crm, 'hotels').mockResolvedValue(HOTELS as never);
    jest.spyOn(api.assignments, 'listFiltered').mockResolvedValue([] as never);
    jest.spyOn(api.attendance, 'listTeam').mockResolvedValue([] as never);
    jest.spyOn(api.calendar, 'teamAbsences').mockResolvedValue([] as never);
    jest.spyOn(api.users, 'list').mockResolvedValue([] as never);
    jest.spyOn(api.employee, 'reviewQueue').mockResolvedValue([] as never);
    jest.spyOn(api.hr, 'listPayroll').mockResolvedValue([] as never);
    jest.spyOn(api.workRequests, 'list').mockResolvedValue([] as never);
    await render(wrap(<Home />));
    await screen.findByText('All (3)');
    // Home is a tab screen: the launcher sits above the tab bar, so the content
    // keeps the tab-bar inset as its floor and never less than the clearance.
    expect(contentPaddingBottom('All (3)')).toBe(Math.max(BottomTabInset, LAUNCHER_CLEARANCE));
    expect(screen.getByText('Scope: Hotel groups')).toBeTruthy();
  });
});

describe('RM-A4: one hotel picker on the room board', () => {
  const day = todayInBerlin();
  const board = {
    hotel: null,
    hotels: [{ id: 'h1', name: 'Hotel Alder' }, { id: 'h2', name: 'Hotel Birke' }],
    day,
    floors: [],
  };

  it('shows a single "Choose a hotel" control and loads the chosen hotel board', async () => {
    const spy = jest.spyOn(api.housekeeping, 'board').mockResolvedValue(board as never);
    await render(wrap(<Housekeeping />));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(screen.getAllByText('Choose a hotel')).toHaveLength(1);

    spy.mockResolvedValue({ ...board, hotel: { id: 'h2', name: 'Hotel Birke' }, floors: [] } as never);
    await fireEvent.press(screen.getByText('Choose a hotel'));
    await fireEvent.press(screen.getByText('Hotel Birke'));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ hotel_id: 'h2' })));
  });
});

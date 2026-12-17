import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SWRConfig } from 'swr';

import { ToastProvider, api, useAuthStore } from '@hotel-crm/mobile-shared';

/**
 * Hotel editing in the manager app (2026-12-16 web/app parity pass).
 *
 * The edit form (admin/hotels/new?id=) existed but no screen opened it, and it
 * had no timezone -- so a hotel could be re-timezoned only on the web, and the
 * App Review demo hotel (America/Los_Angeles) could not be kept that way from
 * a phone. These pin the Edit entry point and the timezone round trip.
 */
const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useSegments: () => [],
  useLocalSearchParams: () => mockParams,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const HotelDetail = require('@/app/hotel/[id]').default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const HotelForm = require('@/app/admin/hotels/new').default;

const HOTEL = {
  id: 'h1', name: 'Hotel Alder', city: 'San Jose', address: '1 Demo Way', country: 'USA',
  timezone: 'America/Los_Angeles', hotel_group_id: 'g1', is_active: true, accepting_jobs: true,
};

function wrap(node: React.ReactNode) {
  return (
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <ToastProvider>{node}</ToastProvider>
      </SWRConfig>
    </SafeAreaProvider>
  );
}

function as(role: string) {
  useAuthStore.setState({ user: { id: 'u1', role, first_name: 'Alma', last_name: 'Beispiel' } } as never);
}

beforeEach(() => {
  mockPush.mockReset();
  mockParams = { id: 'h1' };
  jest.spyOn(api.crm, 'hotel').mockResolvedValue(HOTEL as never);
  jest.spyOn(api.crm, 'hotelGroups').mockResolvedValue([{ id: 'g1', name: 'Demo Group' }] as never);
});

afterEach(() => jest.restoreAllMocks());

describe('hotel detail: Edit entry point', () => {
  it('an admin gets Edit hotel, which opens the form for this hotel', async () => {
    as('admin');
    await render(wrap(<HotelDetail />));
    await waitFor(() => expect(screen.getByText('Edit hotel')).toBeTruthy());
    await fireEvent.press(screen.getByText('Edit hotel'));
    expect(mockPush).toHaveBeenCalledWith('/admin/hotels/new?id=h1');
  });

  it('a manager does not see Edit hotel (the form is admin only)', async () => {
    as('manager');
    await render(wrap(<HotelDetail />));
    await waitFor(() => expect(screen.getAllByText('Hotel Alder').length).toBeGreaterThan(0));
    expect(screen.queryByText('Edit hotel')).toBeNull();
  });
});

describe('hotel form: timezone', () => {
  it("keeps the hotel's own timezone when an admin saves other changes", async () => {
    as('admin');
    const update = jest.spyOn(api.crm, 'updateHotel').mockResolvedValue(HOTEL as never);
    await render(wrap(<HotelForm />));
    await waitFor(() => expect(screen.getByDisplayValue('Hotel Alder')).toBeTruthy());
    await fireEvent.changeText(screen.getByDisplayValue('Hotel Alder'), 'Hotel Alder Nord');
    await fireEvent.press(screen.getByText('Save'));
    await waitFor(() => expect(update).toHaveBeenCalled());
    expect(update.mock.calls[0]![1]).toMatchObject({ name: 'Hotel Alder Nord', timezone: 'America/Los_Angeles' });
  });
});

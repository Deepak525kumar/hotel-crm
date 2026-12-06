import { ReactElement } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { ToastProvider, api, useAuthStore } from '@hotel-crm/mobile-shared';

import Home from '@/app/(app)/index';
import AttendanceScreen from '@/app/(app)/attendance';
import Calendar from '@/app/(app)/calendar';
import Assignments from '@/app/assignments';
import Requests from '@/app/requests';

/**
 * The hotel filter is only worth anything if the chosen id actually reaches
 * the request. A picker wired to state that no fetch reads renders, changes,
 * and filters nothing -- every typecheck and snapshot would still pass. So
 * each screen is driven through the real picker and the assertion is on the
 * api call's arguments.
 *
 * The api object is spied rather than the network mocked: the shared client's
 * own query-string building is covered by api-contract.test.ts.
 */

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

const HOTELS = [
  { id: 'h-a', name: 'Hotel A', city: 'Berlin', is_active: true },
  { id: 'h-b', name: 'Hotel B', city: 'Hamburg', is_active: true },
];

const RM = {
  id: 'u-rm',
  role: 'regional_manager',
  scope_hotel_id: null,
  scope_hotel_group_id: 'g-1',
};
const HOTEL_MANAGER = {
  id: 'u-m',
  role: 'manager',
  scope_hotel_id: 'h-a',
  scope_hotel_group_id: null,
};

function stub<T extends object>(obj: T, method: keyof T, value: unknown) {
  return jest.spyOn(obj, method as never).mockResolvedValue(value as never);
}

let spies: Record<string, jest.SpyInstance>;

beforeEach(() => {
  spies = {
    hotels: stub(api.crm, 'hotels', HOTELS),
    stats: stub(api.analytics, 'stats', undefined),
    leaderboard: stub(api.analytics, 'leaderboard', []),
    reviewQueue: stub(api.employee, 'reviewQueue', []),
    listTeam: stub(api.attendance, 'listTeam', []),
    listFiltered: stub(api.assignments, 'listFiltered', []),
    calendarEntries: stub(api.assignments, 'calendarEntries', []),
    teamAbsences: stub(api.calendar, 'teamAbsences', []),
    workRequests: stub(api.workRequests, 'list', []),
    payroll: stub(api.hr, 'listPayroll', []),
    users: stub(api.users, 'list', []),
  };
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function renderAs(user: object, ui: ReactElement) {
  useAuthStore.setState({ user } as never);
  // A fresh cache per test: SWR's default cache is module-global, so a
  // response from one test would otherwise satisfy the next one's key.
  // ToastProvider because the calendar reports placement outcomes through it.
  // RNTL 14: render and fireEvent are async; un-awaited, `screen` is unbound.
  await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ToastProvider>{ui}</ToastProvider>
    </SWRConfig>
  );
}

/** Opens the picker by its accessible label and chooses Hotel B. */
async function chooseHotelB(pickerLabel: RegExp) {
  await fireEvent.press(await screen.findByLabelText(pickerLabel));
  await fireEvent.press(await screen.findByText('Hotel B'));
}

const lastArg = (spy: jest.SpyInstance) => spy.mock.calls[spy.mock.calls.length - 1][0];

describe('home', () => {
  // Stats and leaderboard left Home with the "how we are doing" band
  // (owner, 2026-12-04); the roster, attendance and job requests carry the
  // hotel now. Absences, the review queue and payslips take no hotel filter.
  it('passes the chosen hotel to the roster, today’s attendance and job requests', async () => {
    await renderAs(RM, <Home />);
    await chooseHotelB(/^analytics\.scope|^Scope/);
    await waitFor(() => expect(lastArg(spies.listFiltered)).toMatchObject({ hotelId: 'h-b' }));
    expect(lastArg(spies.listTeam)).toMatchObject({ hotelId: 'h-b' });
    expect(lastArg(spies.workRequests)).toMatchObject({ hotelId: 'h-b' });
    expect(lastArg(spies.teamAbsences)).not.toHaveProperty('hotelId');
    expect(spies.stats).not.toHaveBeenCalled();
    expect(spies.leaderboard).not.toHaveBeenCalled();
  });

  it('shows a hotel manager no picker and never fetches the hotel list', async () => {
    await renderAs(HOTEL_MANAGER, <Home />);
    await waitFor(() => expect(spies.listFiltered).toHaveBeenCalled());
    expect(screen.queryByLabelText(/^analytics\.scope|^Scope/)).toBeNull();
    expect(spies.hotels).not.toHaveBeenCalled();
    expect(lastArg(spies.listFiltered).hotelId).toBeUndefined();
  });
});

describe('calendar', () => {
  it('passes the chosen hotel to calendar entries and leaves absences unfiltered', async () => {
    await renderAs(RM, <Calendar />);
    await chooseHotelB(/^analytics\.scope|^Scope/);
    await waitFor(() => expect(lastArg(spies.calendarEntries)).toMatchObject({ hotelId: 'h-b' }));
    expect(lastArg(spies.teamAbsences)).not.toHaveProperty('hotelId');
  });

  it('shows a hotel manager no picker', async () => {
    await renderAs(HOTEL_MANAGER, <Calendar />);
    await waitFor(() => expect(spies.calendarEntries).toHaveBeenCalled());
    expect(screen.queryByLabelText(/^analytics\.scope|^Scope/)).toBeNull();
    // No assertion on api.crm.hotels here: useDirectory fetches the hotel
    // list for every caller to name placements, independent of the picker.
    expect(lastArg(spies.calendarEntries).hotelId).toBeUndefined();
  });
});

// The three list screens keep the hotel inside their filter sheet, so the
// sheet has to be opened before the picker exists at all.
const FILTER_BAR = /^common\.filters|^Filters/;
const HOTEL_FIELD = /^fields\.hotel|^Hotel:/;

describe.each([
  ['attendance', () => <AttendanceScreen />, 'listTeam'],
  ['assignments', () => <Assignments />, 'listFiltered'],
  ['requests', () => <Requests />, 'workRequests'],
])('%s', (_name, ui, spyName) => {
  it('passes the chosen hotel as hotelId', async () => {
    await renderAs(RM, ui());
    await fireEvent.press(await screen.findByLabelText(FILTER_BAR));
    await chooseHotelB(HOTEL_FIELD);
    await waitFor(() => expect(lastArg(spies[spyName])).toMatchObject({ hotelId: 'h-b' }));
  });

  it('shows a hotel manager no hotel choice in the filter sheet', async () => {
    await renderAs(HOTEL_MANAGER, ui());
    await fireEvent.press(await screen.findByLabelText(FILTER_BAR));
    await waitFor(() => expect(spies[spyName]).toHaveBeenCalled());
    expect(screen.queryByLabelText(HOTEL_FIELD)).toBeNull();
    expect(spies.hotels).not.toHaveBeenCalled();
    expect(lastArg(spies[spyName]).hotelId).toBeUndefined();
  });
});

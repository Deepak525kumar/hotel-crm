import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { ApiError, ToastProvider, api, useAuthStore } from '@hotel-crm/mobile-shared';
// The REAL matrix -- never a permission list invented for the test.
import { ROLE_PERMISSIONS } from '../../../../backend/src/config/constants';

import Home from '@/app/(app)/index';
import { addDays } from '@/lib/agenda';
import { todayInBerlin } from '@/lib/today';

/**
 * Home, rendered: the bands show names, each inline action calls the client
 * method its own screen uses with the row's id, the fill-gap links carry the
 * gap, and every action follows the real permission matrix.
 */

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

const today = todayInBerlin();
const tomorrow = addDays(today, 1);
const HOTEL = { id: 'h-a', name: 'Adlon' };

const userAs = (key: 'MANAGER' | 'REGIONAL_MANAGER' | 'ADMIN' | 'CHECKER') => ({
  id: 'u-1',
  role: key.toLowerCase(),
  permissions: [...ROLE_PERMISSIONS[key]],
  scope_hotel_id: key === 'MANAGER' ? 'h-a' : null,
  scope_hotel_group_id: key === 'REGIONAL_MANAGER' ? 'g-1' : null,
});

const ASSIGNMENTS = [
  { id: 'as-1', worker_id: 'w-1', hotel_id: 'h-a', hotel: HOTEL, day: today, status: 'CONFIRMED', shift_start_time: '07:00', shift_end_time: '15:00' },
  { id: 'as-2', worker_id: 'w-2', hotel_id: 'h-a', hotel: HOTEL, day: today, status: 'NO_SHOW', shift_start_time: '06:00', shift_end_time: '14:00' },
  { id: 'as-3', worker_id: 'w-3', hotel_id: 'h-a', hotel: HOTEL, day: tomorrow, status: 'CONFIRMED' },
];
const ATTENDANCE = [
  { id: 'att-1', assignment_id: 'as-1', worker_id: 'w-1', status: 'LATE', is_verified: false, check_in_at: `${today}T06:10:00Z`, created_at: '' },
];
const USERS = [
  { id: 'w-1', first_name: 'Ana', last_name: 'Petrova', phone: '+49 170 1' },
  { id: 'w-2', first_name: 'Ben', last_name: 'Ode', phone: '+49 170 2' },
  { id: 'w-3', first_name: 'Cem', last_name: 'Yilmaz' },
];
const PAYSLIPS = [
  { id: 'pr-1', worker_id: 'w-1', period_start: '2026-11-01', period_end: '2026-11-30', status: 'REQUESTED' },
];

let spies: Record<string, jest.SpyInstance>;
const stub = <T extends object>(obj: T, m: keyof T, v: unknown) =>
  jest.spyOn(obj, m as never).mockResolvedValue(v as never);

beforeEach(() => {
  mockPush.mockClear();
  spies = {
    listFiltered: stub(api.assignments, 'listFiltered', ASSIGNMENTS),
    listTeam: stub(api.attendance, 'listTeam', ATTENDANCE),
    teamAbsences: stub(api.calendar, 'teamAbsences', [{ id: 'ab', worker_id: 'w-3', day: today, kind: 'SICK' }]),
    users: stub(api.users, 'list', USERS),
    reviewQueue: stub(api.employee, 'reviewQueue', []),
    payroll: stub(api.hr, 'listPayroll', PAYSLIPS),
    jobs: stub(api.workRequests, 'list', []),
    hotels: stub(api.crm, 'hotels', []),
    updateRecord: stub(api.attendance, 'updateRecord', {}),
    fulfil: stub(api.hr, 'fulfilPayslip', {}),
  };
});
afterEach(() => jest.restoreAllMocks());

async function renderAs(user: object) {
  useAuthStore.setState({ user } as never);
  await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ToastProvider>
        <Home />
      </ToastProvider>
    </SWRConfig>
  );
}

// i18n may or may not be initialised under jest; match key or English.
const L = {
  verify: /^common\.verify$|^Verify$/,
  fulfil: /^hr\.markFulfilledAction$|^Mark fulfilled$/,
  confirm: /^common\.confirm$|^Confirm$/,
  raise: /^requests\.raiseBroadcastAction$|^Raise job request$/,
  place: /^requests\.placeWorkerAction$|^Place worker$/,
  needsMe: /^DASHBOARD\.NEEDSME$|^NEEDS YOUR ATTENTION$/,
};

describe('Home bands', () => {
  it('reads one week of roster, paged at 100, for today through today+6', async () => {
    await renderAs(userAs('MANAGER'));
    await waitFor(() => expect(spies.listFiltered).toHaveBeenCalled());
    expect(spies.listFiltered.mock.calls[0][0]).toMatchObject({
      from: today,
      to: addDays(today, 6),
      perPage: 100,
      page: 1,
    });
    expect(spies.listTeam.mock.calls[0][0]).toMatchObject({ from: today, to: today, perPage: 100 });
    expect(spies.jobs.mock.calls[0][0]).toMatchObject({
      status: ['OPEN', 'PARTIALLY_FILLED'],
      is_broadcast: true,
    });
  });

  it('shows today and tomorrow by name, with the absence named', async () => {
    await renderAs(userAs('MANAGER'));
    expect(await screen.findByText('Ana Petrova')).toBeTruthy();
    expect(screen.getByText('Ben Ode')).toBeTruthy();
    // Tomorrow starts closed (owner report 2026-12-14: the open cards filled
    // Home); opening it shows names only.
    expect(screen.queryByText('Cem Yilmaz')).toBeNull();
    await fireEvent.press(screen.getAllByLabelText('Adlon').at(-1)!);
    expect(screen.getByText('Cem Yilmaz')).toBeTruthy();
  });

  it('Verify calls PATCH /attendance/:id with the row’s attendance id', async () => {
    await renderAs(userAs('REGIONAL_MANAGER'));
    await fireEvent.press(await screen.findByText(L.verify));
    await waitFor(() =>
      expect(spies.updateRecord).toHaveBeenCalledWith('att-1', { is_verified: true })
    );
  });

  it('Mark fulfilled confirms first, then fulfils that request', async () => {
    await renderAs(userAs('ADMIN'));
    // Positive control for the "hidden when nothing waits" test below.
    expect(await screen.findByText(L.needsMe)).toBeTruthy();
    await fireEvent.press(await screen.findByText(L.fulfil));
    expect(spies.fulfil).not.toHaveBeenCalled();
    await fireEvent.press(await screen.findByText(L.confirm));
    await waitFor(() => expect(spies.fulfil).toHaveBeenCalledWith('pr-1'));
  });

  it('shows the inline error when a write fails', async () => {
    spies.updateRecord.mockRejectedValue(new ApiError('FORBIDDEN', 'no', 403));
    await renderAs(userAs('MANAGER'));
    await fireEvent.press(await screen.findByText(L.verify));
    expect(
      await screen.findByText(/^dashboard\.actionFailed$|^That didn't work/)
    ).toBeTruthy();
  });

  it('a no-show row raises a job request prefilled with the gap', async () => {
    await renderAs(userAs('MANAGER'));
    await fireEvent.press(await screen.findByText(L.raise));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/requests/new-broadcast',
      params: {
        hotel_id: 'h-a',
        shift_date: today,
        shift_start_time: '06:00',
        shift_end_time: '14:00',
        headcount: '1',
      },
    });
  });

  it('a no-show row places a worker via the calendar on that day', async () => {
    await renderAs(userAs('MANAGER'));
    await fireEvent.press(await screen.findByText(L.place));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/calendar',
      params: { date: today, place: '1', hotel_id: 'h-a' },
    });
  });

  it('hides the fill-gap links while job dispatch is off (404)', async () => {
    spies.jobs.mockRejectedValue(new ApiError('NOT_FOUND', 'off', 404));
    await renderAs(userAs('MANAGER'));
    await screen.findByText('Ben Ode');
    await waitFor(() => expect(spies.jobs).toHaveBeenCalled());
    expect(screen.queryByText(L.raise)).toBeNull();
    expect(screen.queryByText(L.place)).toBeNull();
  });

  it('offers no action to a role the real matrix does not grant', async () => {
    await renderAs(userAs('CHECKER'));
    // No users:read either, so no directory: wait on the roster itself.
    await waitFor(() => expect(screen.getAllByText('Adlon').length).toBeGreaterThan(0));
    for (const label of [L.verify, L.fulfil, L.raise, L.place]) {
      expect(screen.queryByText(label)).toBeNull();
    }
  });

  it('hides "needs me" entirely when nothing is waiting', async () => {
    spies.listFiltered.mockResolvedValue([]);
    spies.listTeam.mockResolvedValue([]);
    spies.payroll.mockResolvedValue([]);
    await renderAs(userAs('MANAGER'));
    await waitFor(() => expect(spies.payroll).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(L.needsMe)).toBeNull());
  });

  it('a week cell opens the calendar on that day', async () => {
    await renderAs(userAs('MANAGER'));
    const cell = await screen.findByLabelText(new RegExp(`^Adlon, .*: 1$`));
    await fireEvent.press(cell);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/calendar', params: { date: tomorrow } });
  });
});

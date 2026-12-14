import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { api, useAuthStore } from '@hotel-crm/mobile-shared';

import Assignments from '@/app/assignments';
import { groupByHotel } from '@/lib/assignment-groups';

/**
 * Owner 2026-12-14: the Assignments tab needed a search, better cards with
 * more information, and hotel-wise options. Search, hotel and status used to
 * be hidden in a sheet, and a row never said who the shift was for.
 */
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useRouter: () => ({ back: jest.fn() }) }));

const HOTELS = [
  { id: 'h-a', name: 'Hotel Alder', city: 'Berlin', is_active: true },
  { id: 'h-b', name: 'Hotel Birke', city: 'Hamburg', is_active: true },
];
const row = (id: string, hotel: { id: string; name: string }, over: object = {}) => ({
  id, worker_id: `w-${id}`, worker_name: `Worker ${id}`, hotel_id: hotel.id, hotel, status: 'CONFIRMED',
  day: '2026-12-14', shift_start_time: '08:00', shift_end_time: '16:00', created_at: '', work_request_id: null, ...over,
});
const ROWS = [
  row('1', { id: 'h-b', name: 'Hotel Birke' }),
  row('2', { id: 'h-a', name: 'Hotel Alder' }, { status: 'IN_PROGRESS', started_at: '2026-12-14T07:05:00Z' }),
  row('3', { id: 'h-a', name: 'Hotel Alder' }, { rework_of_assignment_id: 'x' }),
];
const RM = { id: 'u-rm', role: 'regional_manager', scope_hotel_id: null, scope_hotel_group_id: 'g-1' };
const HOTEL_MANAGER = { id: 'u-m', role: 'manager', scope_hotel_id: 'h-a', scope_hotel_group_id: null };

let list: jest.SpyInstance;
beforeEach(() => {
  jest.spyOn(api.crm, 'hotels').mockResolvedValue(HOTELS as never);
  list = jest.spyOn(api.assignments, 'listFiltered').mockResolvedValue(ROWS as never);
});
afterEach(() => jest.restoreAllMocks());

async function renderAs(user: object) {
  useAuthStore.setState({ user } as never);
  await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <Assignments />
    </SWRConfig>
  );
}

describe('groupByHotel', () => {
  it('one header per hotel, by name, keeping the server order inside', () => {
    const g = groupByHotel(ROWS as never);
    expect(g.map((x) => [x.hotelName, x.rows.map((r) => r.id)])).toEqual([
      ['Hotel Alder', ['2', '3']],
      ['Hotel Birke', ['1']],
    ]);
  });
});

describe('Assignments screen', () => {
  it('cards say who, where, when, check-in and rework', async () => {
    await renderAs(RM);
    expect(await screen.findByText('Worker 2')).toBeTruthy();
    expect(screen.getByText(/Checked in/)).toBeTruthy();
    expect(screen.getByText('Rework needed')).toBeTruthy();
    // Grouped for an RM with every hotel shown.
    expect(screen.getByText(/^Hotel Alder · 2$/i)).toBeTruthy();
  });

  it('a hotel chip filters on the server by that hotel', async () => {
    await renderAs(RM);
    await fireEvent.press(await screen.findByLabelText('Hotel Birke'));
    await waitFor(() => expect(list.mock.calls.at(-1)?.[0]).toMatchObject({ hotelId: 'h-b' }));
  });

  it('search is on screen and reaches the request', async () => {
    await renderAs(RM);
    await fireEvent.changeText(screen.getByLabelText('Search'), 'Alder');
    await waitFor(() => expect(list.mock.calls.at(-1)?.[0]).toMatchObject({ q: 'Alder' }), { timeout: 2000 });
  });

  it('a hotel manager gets no hotel chips and no grouping', async () => {
    await renderAs(HOTEL_MANAGER);
    expect(await screen.findByText('Worker 1')).toBeTruthy();
    expect(screen.queryByLabelText('Hotel Birke')).toBeNull();
    expect(screen.queryByText(/^Hotel Alder · 2$/i)).toBeNull();
  });
});

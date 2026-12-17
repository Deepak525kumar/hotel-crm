import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { ToastProvider, api, useAuthStore, type Attendance } from '@hotel-crm/mobile-shared';

import AttendanceScreen from '@/app/(app)/attendance';
import { attendanceSummary, groupByShiftDay, initialsOf, shiftDayOf } from '@/lib/attendance-format';
import { todayInBerlin } from '@/lib/today';

/**
 * Manager Attendance tab (owner, 2026-12-17): "the attendance tab is showing
 * nothing in manager app" and "its UI is still not good, improve it".
 *
 * The emptiness was server-side (the range filtered on expected_start, which
 * calendar shifts never have; attendance-list-shift-day.db.test.ts). These
 * pin the screen half: a calendar-shift row with no expected_start is shown
 * under its day, the summary tiles count the range, and a tile is a filter
 * that reaches the server.
 */

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

const today = todayInBerlin();

const row = (over: Partial<Attendance>): Attendance =>
  ({
    id: 'a1',
    assignment_id: 's1',
    worker_id: 'w1',
    hotel_id: 'h1',
    status: 'PRESENT',
    check_in_at: `${today}T12:14:00.000Z`,
    check_out_at: null,
    expected_start: null,
    day: today,
    created_at: `${today}T12:14:00.000Z`,
    worker: { id: 'w1', first_name: 'Mira', last_name: 'Testperson' },
    hotel: { id: 'h1', name: 'test hotel' },
    ...over,
  }) as Attendance;

const ROWS = [
  row({}),
  row({ id: 'a2', worker_id: 'w2', status: 'LATE', check_out_at: `${today}T16:00:00.000Z`,
    worker: { id: 'w2', first_name: 'Jonas', last_name: 'Beispiel' } }),
  row({ id: 'a3', worker_id: 'w3', status: 'ABSENT', check_in_at: null, day: '2026-12-01',
    worker: { id: 'w3', first_name: 'Kira', last_name: 'Muster' } }),
];

let listTeam: jest.SpyInstance;

beforeEach(() => {
  jest.spyOn(api.crm, 'hotels').mockResolvedValue([] as never);
  listTeam = jest.spyOn(api.attendance, 'listTeam').mockResolvedValue(ROWS as never);
  useAuthStore.setState({ user: { id: 'u-m', role: 'manager', scope_hotel_id: 'h1', scope_hotel_group_id: null } } as never);
});

afterEach(() => jest.restoreAllMocks());

async function renderScreen() {
  await render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ToastProvider>
        <AttendanceScreen />
      </ToastProvider>
    </SWRConfig>
  );
}

describe('attendance screen', () => {
  it('shows a calendar-shift row (no expected_start) under Today, with initials and an on-site mark', async () => {
    await renderScreen();
    expect(await screen.findByText('Mira Testperson')).toBeTruthy();
    expect(screen.getByText('MT')).toBeTruthy();
    expect(screen.getAllByTestId('on-site-dot')).toHaveLength(1);
    expect(screen.getAllByText('test hotel').length).toBeGreaterThan(0);
  });

  it('tiles count the range: one on site, one late, one absent; no Unverified tile (verification removed 2026-12-17)', async () => {
    await renderScreen();
    await screen.findByText('Mira Testperson');
    expect(screen.getByTestId('tile-onSite').props.accessibilityLabel).toMatch(/: 1$/);
    expect(screen.queryByTestId('tile-unverified')).toBeNull();
    expect(screen.queryByText(/Verified|Unverified|status\.(un)?verified/)).toBeNull();
    expect(screen.getByTestId('tile-LATE').props.accessibilityLabel).toMatch(/: 1$/);
    expect(screen.getByTestId('tile-ABSENT').props.accessibilityLabel).toMatch(/: 1$/);
  });

  it('a tile filters on the server, and tapping it again clears the filter', async () => {
    await renderScreen();
    await screen.findByText('Mira Testperson');
    // SWR fetches on the next tick after the key changes: wait for the call.
    await fireEvent.press(screen.getByTestId('tile-onSite'));
    await waitFor(() => expect(listTeam).toHaveBeenCalledWith(expect.objectContaining({ open: true })));
    await fireEvent.press(screen.getByTestId('tile-LATE'));
    await waitFor(() =>
      expect(listTeam).toHaveBeenCalledWith(expect.objectContaining({ status: 'LATE', open: true }))
    );
    listTeam.mockClear();
    await fireEvent.press(screen.getByTestId('tile-LATE'));
    await waitFor(() =>
      expect(listTeam.mock.calls.some(([a]) => a.status === undefined && a.open === true)).toBe(true)
    );
    // Nothing asks the server for a verification filter any more.
    expect(listTeam.mock.calls.every(([a]) => !('isVerified' in a))).toBe(true);
  });
});

describe('attendance-format helpers for the redesign', () => {
  it('dates a calendar shift by its day, never by the missing expected_start', () => {
    expect(shiftDayOf(row({ day: '2026-12-17', expected_start: null }))).toBe('2026-12-17');
    // An older backend without `day`: the Berlin check-in day.
    expect(shiftDayOf(row({ day: undefined, check_in_at: '2026-12-16T23:30:00.000Z' }))).toBe('2026-12-17');
  });

  it('groups newest day first and keeps undated rows last', () => {
    const g = groupByShiftDay([
      row({ id: 'x', day: '2026-12-15' }),
      row({ id: 'y', day: '2026-12-17' }),
      row({ id: 'z', day: undefined, check_in_at: null, expected_start: null }),
      row({ id: 'w', day: '2026-12-17' }),
    ]);
    expect(g.map((d) => d.day)).toEqual(['2026-12-17', '2026-12-15', '']);
    expect(g[0]!.rows.map((r) => r.id)).toEqual(['y', 'w']);
  });

  it('summary and initials', () => {
    expect(attendanceSummary(ROWS)).toEqual({ onSite: 1, late: 1, absent: 1 });
    expect(initialsOf('Mira Testperson')).toBe('MT');
    expect(initialsOf('  ')).toBe('?');
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { ToastProvider, api, formatDayLabel } from '@hotel-crm/mobile-shared';

import DeletionRequests from '@/app/deletion-requests';

/**
 * A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23: a manager completes a
 * deletion another person filed. The list is server-scoped; this screen only
 * renders it, confirms, completes and reloads.
 */
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

const CREATED = '2026-12-20T09:00:00.000Z';

const ROW = {
  id: 'r1',
  status: 'REQUESTED' as const,
  reason: null,
  created_at: CREATED,
  completed_at: null,
  user: { id: 'u9', name: 'Anna Braun', role: 'worker', email: 'a@example.invalid' },
};

const renderScreen = () =>
  render(
    <ToastProvider>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <DeletionRequests />
      </SWRConfig>
    </ToastProvider>
  );

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Deletion requests screen', () => {
  it('lists each request with the name and the date it was asked', async () => {
    jest.spyOn(api.users, 'deletionRequests').mockResolvedValue([ROW] as never);
    await renderScreen();

    expect(await screen.findByText('Anna Braun')).toBeTruthy();
    const date = formatDayLabel(CREATED, 'en');
    expect(screen.getByText(`Asked on ${date}`, { exact: false })).toBeTruthy();
  });

  it('completes after confirmation, then reloads the list', async () => {
    const list = jest.spyOn(api.users, 'deletionRequests').mockResolvedValue([ROW] as never);
    const complete = jest.spyOn(api.users, 'completeDeletion').mockResolvedValue({} as never);
    await renderScreen();

    await screen.findByText('Anna Braun');
    fireEvent.press(screen.getAllByText('Complete deletion')[0]);
    expect(await screen.findByText('Delete the account of Anna Braun? This cannot be undone in the app.')).toBeTruthy();
    expect(complete).not.toHaveBeenCalled();

    fireEvent.press(screen.getAllByText('Complete deletion').at(-1)!);

    await waitFor(() => expect(complete).toHaveBeenCalledWith('r1'));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Account deleted.')).toBeTruthy();
  });

  it('shows the empty state when nothing is waiting', async () => {
    jest.spyOn(api.users, 'deletionRequests').mockResolvedValue([] as never);
    await renderScreen();

    expect(await screen.findByText('No one has asked to delete their account.')).toBeTruthy();
  });
});

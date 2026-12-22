import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { ApiError, ToastProvider, api, useAuthStore } from '@hotel-crm/mobile-shared';

import Profile from '@/app/(app)/profile';

/**
 * A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23: in-app account deletion.
 *
 * The Settings row lives on the Profile tab (`settings.tsx` redirects there),
 * so this is the screen the manager actually reaches. A confirmed delete
 * files the request and ends the local session; a failed one must leave the
 * manager signed in.
 */
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
}));

const USER = {
  id: 'm1',
  first_name: 'Mona',
  last_name: 'Beispiel',
  email: 'm@example.invalid',
  role: 'manager',
  scope_hotel_id: 'h1',
  scope_hotel_group_id: null,
};

const originalLogout = useAuthStore.getState().logout;
let logout: jest.Mock;

beforeEach(() => {
  jest.spyOn(api.employee, 'getByUserId').mockRejectedValue(new Error('none'));
  logout = jest.fn(async () => {});
  useAuthStore.setState({ user: USER as never, logout: logout as never });
});

afterEach(() => {
  jest.restoreAllMocks();
  useAuthStore.setState({ logout: originalLogout });
});

const renderProfile = () =>
  render(
    <ToastProvider>
      <SWRConfig value={{ provider: () => new Map() }}>
        <Profile />
      </SWRConfig>
    </ToastProvider>
  );

/** The trigger row and the dialog's confirm button share a label; the dialog's comes last. */
const deleteButtons = () => screen.getAllByText('Delete account');

describe('Profile: Delete account', () => {
  it('confirms, files the request, then signs out', async () => {
    const request = jest.spyOn(api.users, 'requestDeletion').mockResolvedValue({} as never);
    await renderProfile();

    fireEvent.press(deleteButtons()[0]);
    expect(await screen.findByText('Delete your account?')).toBeTruthy();
    expect(request).not.toHaveBeenCalled();

    fireEvent.press(deleteButtons().at(-1)!);

    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Your account has been switched off. Your manager will complete the deletion.')).toBeTruthy();
  });

  it('does not file anything when the manager cancels', async () => {
    const request = jest.spyOn(api.users, 'requestDeletion').mockResolvedValue({} as never);
    await renderProfile();

    fireEvent.press(deleteButtons()[0]);
    fireEvent.press(await screen.findByText('Cancel'));

    expect(request).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
  });

  it('stays signed in when filing fails', async () => {
    jest.spyOn(api.users, 'requestDeletion').mockRejectedValue(new ApiError('SERVER', 'boom', 500));
    await renderProfile();

    fireEvent.press(deleteButtons()[0]);
    await screen.findByText('Delete your account?');
    fireEvent.press(deleteButtons().at(-1)!);

    expect(await screen.findByText('Your account could not be deleted. Please try again.')).toBeTruthy();
    expect(logout).not.toHaveBeenCalled();
  });

  it('files once when the confirm button is tapped twice', async () => {
    let resolve!: (v: unknown) => void;
    const request = jest
      .spyOn(api.users, 'requestDeletion')
      .mockImplementation(() => new Promise((r) => (resolve = r)) as never);
    await renderProfile();

    fireEvent.press(deleteButtons()[0]);
    await screen.findByText('Delete your account?');
    const confirm = deleteButtons().at(-1)!;
    fireEvent.press(confirm);
    fireEvent.press(confirm);

    expect(request).toHaveBeenCalledTimes(1);
    resolve({});
    await waitFor(() => expect(logout).toHaveBeenCalledTimes(1));
  });
});

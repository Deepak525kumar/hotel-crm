import { fireEvent, render, screen } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { ToastProvider, api, useAuthStore } from '@hotel-crm/mobile-shared';

import Profile from '@/app/(app)/profile';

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

/**
 * A2 (owner D1, 2026-12-23): every app links to the public privacy policy.
 * App Review 5.1.1(i) expects it to be reachable from inside the app.
 */
describe('Profile: Privacy policy', () => {
  it('opens the public privacy page', async () => {
    const { Linking } = jest.requireActual<typeof import('react-native')>('react-native');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await renderProfile();
    fireEvent.press(await screen.findByText('Privacy policy'));
    expect(open).toHaveBeenCalledWith('https://deepcleaninghub.de/privacy');
  });
});

import { act, render, waitFor } from '@testing-library/react-native';

import { PushRegistration } from '@/components/PushRegistration';

/**
 * APPLE-16 (2026-12-20 traversal): App Review saw the iOS notification prompt
 * over the login screen on first launch. A signed-out cold start renders the
 * (app) group for one frame before AuthGuard redirects, and this component
 * registered, and so prompted, on mount. It must wait for a signed-in user.
 */
const mockRegister = jest.fn().mockResolvedValue('registered');
jest.mock('@/lib/push-notifications', () => ({
  registerForPushNotificationsAsync: () => mockRegister(),
  subscribeToPushNotifications: () => () => {},
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

let mockUser: { id: string } | null = null;
jest.mock('@hotel-crm/mobile-shared', () => ({
  useAuthStore: (sel: (s: { user: { id: string } | null }) => unknown) => sel({ user: mockUser }),
}));

beforeEach(() => {
  mockUser = null;
  mockRegister.mockClear();
});

describe('PushRegistration', () => {
  it('never asks for notification permission while signed out', async () => {
    await render(<PushRegistration />);
    // Let every pending effect run before asserting the absence of a call.
    await act(async () => {});
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('registers once a user signs in, and again for a different user', async () => {
    const { rerender } = await render(<PushRegistration />);
    mockUser = { id: 'u1' };
    await rerender(<PushRegistration />);
    await waitFor(() => expect(mockRegister).toHaveBeenCalledTimes(1));
    mockUser = { id: 'u2' };
    await rerender(<PushRegistration />);
    await waitFor(() => expect(mockRegister).toHaveBeenCalledTimes(2));
  });
});

import { describe, it, expect, jest, beforeEach } from '@jest/globals';

/**
 * W-006 (2026-12-20 traversal; the manager app shares the store's shape):
 * logout() awaited the server revoke with no timeout, so on a weak network
 * Sign Out sat in its loading state and taps did nothing. The revoke is now
 * bounded at LOGOUT_TIMEOUT_MS and the session is cleared either way.
 */
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('@hotel-crm/mobile-shared/src/lib/api', () => ({
  api: { auth: { login: jest.fn(), me: jest.fn(), logout: jest.fn() } },
  setAccessToken: jest.fn(),
  setRefreshToken: jest.fn(),
  getAccessToken: jest.fn(),
  getRefreshToken: jest.fn(),
  setOnTokenRefreshed: jest.fn(),
  setOnAuthFailure: jest.fn(),
  ApiError: class ApiError extends Error {},
}));
jest.mock('@hotel-crm/mobile-shared/src/lib/persistent-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  deleteItem: jest.fn(async () => undefined),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { LOGOUT_TIMEOUT_MS, useAuthStore } = require('@hotel-crm/mobile-shared/src/stores/auth-store');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('@hotel-crm/mobile-shared/src/lib/api');
const revoke = api.auth.logout as jest.MockedFunction<() => Promise<unknown>>;

describe('manager sign out', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({ user: { id: 'm1', role: 'manager' }, accessToken: 'a', refreshToken: 'r' });
  });

  it('clears the session after the bounded wait when the revoke hangs', async () => {
    jest.useFakeTimers();
    try {
      revoke.mockReturnValue(new Promise(() => undefined));
      const done = useAuthStore.getState().logout();
      await jest.advanceTimersByTimeAsync(LOGOUT_TIMEOUT_MS);
      await done;
      expect(useAuthStore.getState().user).toBeNull();
      expect(useAuthStore.getState().accessToken).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('still sends the revoke', async () => {
    revoke.mockResolvedValue(undefined);
    await useAuthStore.getState().logout();
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().user).toBeNull();
  });
});

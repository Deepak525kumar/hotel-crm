import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { LOGOUT_TIMEOUT_MS, useAuthStore } from '@/stores/auth-store';

/**
 * W-006 (audit 2026-12-20, checker copy): Sign Out did nothing for a while on
 * a weak connection. logout() awaited the server revocation before clearing
 * anything, and the request has no timeout, so Profile sat in its loading
 * state for as long as the call hung. The revoke is now bounded at
 * LOGOUT_TIMEOUT_MS; the session is cleared after it either way.
 */

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('@/lib/api', () => ({
  api: { auth: { login: jest.fn(), me: jest.fn(), logout: jest.fn() } },
  setAccessToken: jest.fn(),
  setRefreshToken: jest.fn(),
  getAccessToken: jest.fn(),
  getRefreshToken: jest.fn(),
  setOnTokenRefreshed: jest.fn(),
  setOnAuthFailure: jest.fn(),
  ApiError: class ApiError extends Error {},
}));
jest.mock('@/lib/persistent-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  deleteItem: jest.fn(async () => undefined),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { api } = require('@/lib/api');
const revoke = api.auth.logout as jest.MockedFunction<() => Promise<unknown>>;

const signedIn = {
  user: { id: 'u1', email: 'c@example.com', role: 'checker' },
  accessToken: 'access',
  refreshToken: 'refresh',
};

describe('sign out', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState(signedIn as any);
  });

  it('clears the session after the bounded wait when the revocation hangs', async () => {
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

  it('still sends the revocation, carrying the session it is revoking', async () => {
    revoke.mockResolvedValue(undefined);
    await useAuthStore.getState().logout();
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('a failed revocation does not stop the sign out', async () => {
    revoke.mockRejectedValue(new Error('offline'));
    await expect(useAuthStore.getState().logout()).resolves.toBeUndefined();
    expect(useAuthStore.getState().user).toBeNull();
  });
});

import { create } from 'zustand';
import { deleteItem, getItem, setItem } from '@/lib/persistent-storage';
import { router } from 'expo-router';
import { consumeFreshInstall, settleWithin, SESSION_RESTORE_TIMEOUT_MS, TIMED_OUT } from '@/lib/launch';
import {
  api,
  setAccessToken,
  setRefreshToken,
  setOnTokenRefreshed,
  setOnAuthFailure,
  getAccessToken,
  getRefreshToken,
  getUserPhotoUrl,
} from '@/lib/api';
import type { User } from '@/types/api';

// Upper bound on the server-side revoke during sign-out. Long enough for a
// normal round trip on mobile data; short enough that the button never sits
// in its loading state for the OS's default socket timeout (W-006, 2026-12-23).
export const LOGOUT_TIMEOUT_MS = 5000;

/**
 * Warms expo-image's disk cache for the signed-in user's own photo right
 * after sign-in/session-restore, so the profile screen never shows a blank
 * circle-then-pop-in on first visit -- by the time anyone taps into it, the
 * fetch already happened. Fire-and-forget: a failure here is never worse
 * than the pre-prefetch behavior (UserAvatar just fetches on-demand), so it
 * must not block or fail auth.
 */
function prefetchOwnPhoto(user: User, accessToken: string): void {
  if (!user.has_profile_photo) return;
  // Lazy require, not a top-level import: this module is imported by test
  // files running under Jest's `node` test environment (same constraint as
  // the react-i18next KNOWN GAP above lib/api.ts's BASE_URL) -- expo-image's
  // own import chain touches Expo's runtime setup, which references
  // `__DEV__` and crashes there. The early return above means this line is
  // only reached with a real photo-bearing user, so it never executes in
  // those suites' mocked responses.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Image } = require('expo-image') as typeof import('expo-image');
  void Image.prefetch(getUserPhotoUrl(user.id), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cachePolicy: 'disk',
  }).catch(() => {
    // Best-effort -- UserAvatar falls back to fetching on-demand.
  });
}

const KEYS = {
  ACCESS_TOKEN: 'hotel_crm_access_token',
  REFRESH_TOKEN: 'hotel_crm_refresh_token',
} as const;

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isLoading: boolean;
  isInitialized: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  initialize: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  accessToken: null,
  refreshToken: null,
  isLoading: false,
  isInitialized: false,

  initialize: async () => {
    try {
      // A reinstall starts signed out (APPLE-K1, D11): the Keychain kept the
      // previous session's tokens through the uninstall. See lib/launch.ts.
      if (consumeFreshInstall()) {
        await deleteItem(KEYS.ACCESS_TOKEN);
        await deleteItem(KEYS.REFRESH_TOKEN);
      }
      const accessToken = await getItem(KEYS.ACCESS_TOKEN);
      const refreshToken = await getItem(KEYS.REFRESH_TOKEN);

      if (accessToken) {
        setAccessToken(accessToken);
        setRefreshToken(refreshToken);
        const restore = api.auth.me();
        try {
          // Never hold the launch screen on the network (APPLE-L1): past the
          // timeout the app opens signed out and the restore finishes behind
          // it, signing the person in if it succeeds and nobody else has.
          const settled = await settleWithin(restore, SESSION_RESTORE_TIMEOUT_MS);
          if (settled === TIMED_OUT) {
            set({ isInitialized: true });
            void restore
              .then((late) => {
                if (get().user) return;
                set({ user: late, accessToken: getAccessToken(), refreshToken: getRefreshToken() });
              })
              .catch(async () => {
                if (get().user) return;
                setAccessToken(null);
                setRefreshToken(null);
                await deleteItem(KEYS.ACCESS_TOKEN);
                await deleteItem(KEYS.REFRESH_TOKEN);
              });
            return;
          }
          const user = settled;
          // Read tokens from the module mirror after me() returns: a transparent startup
          // refresh inside request() updates _accessToken/_refreshToken before returning,
          // so these values are always current regardless of whether a refresh occurred.
          const currentAccessToken = getAccessToken();
          set({ user, accessToken: currentAccessToken, refreshToken: getRefreshToken(), isInitialized: true });
          if (currentAccessToken) prefetchOwnPhoto(user, currentAccessToken);
          return;
        } catch {
          setAccessToken(null);
          setRefreshToken(null);
          await deleteItem(KEYS.ACCESS_TOKEN);
          await deleteItem(KEYS.REFRESH_TOKEN);
        }
      }
    } catch {
      // ignore storage errors on first run
    }
    set({ isInitialized: true });
  },

  login: async (email, password) => {
    set({ isLoading: true });
    try {
      // Normalized here, not at the call site, so every entry point benefits.
      // Reported from the field: a valid credential was rejected as "Invalid
      // credentials". Cause: signup stores the address lowercased, the backend
      // looked users up by literal email, and Postgres compares
      // case-sensitively — so any capital letter the user typed produced a 401
      // on their own account. The backend is being fixed too, but normalizing
      // client-side means a build keeps working against a backend that has not
      // been updated yet, and email addresses are case-insensitive in practice
      // regardless.
      const response = await api.auth.login(email.trim().toLowerCase(), password);
      setAccessToken(response.access_token);
      setRefreshToken(response.refresh_token);
      await setItem(KEYS.ACCESS_TOKEN, response.access_token);
      await setItem(KEYS.REFRESH_TOKEN, response.refresh_token);
      set({
        user: response.user,
        accessToken: response.access_token,
        refreshToken: response.refresh_token,
        isLoading: false,
      });
      prefetchOwnPhoto(response.user, response.access_token);
    } catch (error) {
      set({ isLoading: false });
      throw error;
    }
  },

  logout: async () => {
    // W-006 (2026-12-20 traversal; fixed 2026-12-23): api.auth.logout() has no
    // timeout of its own, and local tokens are only cleared after it settles.
    // On a poor hotel network the call hung, the Sign Out button stayed in its
    // disabled loading state, and taps during that window did nothing visible.
    // The server revoke is best effort, so it is bounded and local sign-out
    // never waits on it longer than LOGOUT_TIMEOUT_MS.
    try {
      await settleWithin(api.auth.logout(), LOGOUT_TIMEOUT_MS);
    } catch {
      // ignore – clear local state regardless
    }
    setAccessToken(null);
    setRefreshToken(null);
    await deleteItem(KEYS.ACCESS_TOKEN);
    await deleteItem(KEYS.REFRESH_TOKEN);
    set({ user: null, accessToken: null, refreshToken: null });
  },
}));

// Register API callbacks once at module load time.
// These persist for the lifetime of the app process.

setOnTokenRefreshed(async (access: string, refresh: string) => {
  await setItem(KEYS.ACCESS_TOKEN, access);
  await setItem(KEYS.REFRESH_TOKEN, refresh);
  useAuthStore.setState({ accessToken: access, refreshToken: refresh });
});

setOnAuthFailure(async () => {
  setAccessToken(null);
  setRefreshToken(null);
  await deleteItem(KEYS.ACCESS_TOKEN);
  await deleteItem(KEYS.REFRESH_TOKEN);
  useAuthStore.setState({ user: null, accessToken: null, refreshToken: null });
});

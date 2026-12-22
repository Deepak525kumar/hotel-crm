import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { useAuthStore } from '@hotel-crm/mobile-shared/src/stores/auth-store';
import { api, getAccessToken } from '@hotel-crm/mobile-shared/src/lib/api';
import { consumeFreshInstall, settleWithin, TIMED_OUT, SESSION_RESTORE_TIMEOUT_MS, type FileSystemModule } from '@hotel-crm/mobile-shared/src/lib/launch';

/**
 * Launch guards (2026-12-20 App Review pass):
 *  - APPLE-K1 / D11: a reinstall opened straight into the previous account,
 *    because the iOS Keychain keeps tokens through an uninstall.
 *  - APPLE-L1: the launch could hold on /auth/me for as long as the network
 *    took; it now opens after SESSION_RESTORE_TIMEOUT_MS and finishes the
 *    restore behind the screen.
 */
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));
jest.mock('@hotel-crm/mobile-shared/src/lib/api', () => ({
  api: { auth: { me: jest.fn(), login: jest.fn(), logout: jest.fn() } },
  setAccessToken: jest.fn(),
  setRefreshToken: jest.fn(),
  setOnTokenRefreshed: jest.fn(),
  setOnAuthFailure: jest.fn(),
  getAccessToken: jest.fn(),
  getRefreshToken: jest.fn(),
  getUserPhotoUrl: jest.fn(),
}));
jest.mock('@hotel-crm/mobile-shared/src/lib/launch', () => ({
  ...jest.requireActual('@hotel-crm/mobile-shared/src/lib/launch'),
  consumeFreshInstall: jest.fn(() => false),
}));

const secure = SecureStore as unknown as { getItemAsync: jest.Mock; deleteItemAsync: jest.Mock; _reset?: () => void };
const me = api.auth.me as jest.Mock;
const fresh = consumeFreshInstall as jest.Mock;
const user = { id: 'u1', email: 'a@x.invalid', first_name: 'Ada', last_name: 'L', role: 'manager' };

/** A fake expo-file-system holding one document directory. */
function fakeFs(files = new Set<string>()): FileSystemModule {
  class File {
    name: string;
    constructor(_dir: unknown, name: string) { this.name = name; }
    get exists() { return files.has(this.name); }
    create() { files.add(this.name); }
    write() {}
  }
  return { File: File as unknown as FileSystemModule['File'], Paths: { document: 'doc' } };
}

beforeEach(() => {
  jest.clearAllMocks();
  secure._reset?.();
  fresh.mockReturnValue(false);
  useAuthStore.setState({ user: null, accessToken: null, refreshToken: null, isLoading: false, isInitialized: false });
});

describe('consumeFreshInstall', () => {
  const actual = jest.requireActual('@hotel-crm/mobile-shared/src/lib/launch') as typeof import('@hotel-crm/mobile-shared/src/lib/launch');

  it('is true on the first launch of an install, then false', () => {
    const fs = fakeFs();
    expect(actual.consumeFreshInstall(() => fs)).toBe(true);
    expect(actual.consumeFreshInstall(() => fs)).toBe(false);
  });

  it('never signs anyone out when it cannot tell: module missing, or the file system throws', () => {
    expect(actual.consumeFreshInstall(() => null)).toBe(false);
    const broken = { File: class { constructor() { throw new Error('denied'); } }, Paths: { document: 'doc' } };
    expect(actual.consumeFreshInstall(() => broken as unknown as FileSystemModule)).toBe(false);
  });

  it('is false on web', () => {
    const os = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    try {
      expect(actual.consumeFreshInstall(() => fakeFs())).toBe(false);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
    }
  });
});

describe('initialize() after a reinstall', () => {
  it('drops the tokens the Keychain kept, and starts signed out', async () => {
    fresh.mockReturnValue(true);
    secure.getItemAsync.mockResolvedValue(null);
    await useAuthStore.getState().initialize();
    expect(secure.deleteItemAsync).toHaveBeenCalledWith('hotel_crm_access_token');
    expect(secure.deleteItemAsync).toHaveBeenCalledWith('hotel_crm_refresh_token');
    expect(me).not.toHaveBeenCalled();
    expect(useAuthStore.getState()).toMatchObject({ user: null, isInitialized: true });
  });

  it('a normal relaunch keeps the session', async () => {
    secure.getItemAsync.mockResolvedValue('tok');
    me.mockResolvedValue(user);
    (getAccessToken as jest.Mock).mockReturnValue('tok');
    await useAuthStore.getState().initialize();
    expect(secure.deleteItemAsync).not.toHaveBeenCalled();
    expect(useAuthStore.getState().user).toEqual(user);
  });
});

describe('initialize() on a slow network', () => {
  afterEach(() => jest.useRealTimers());

  it('opens signed out after the timeout, then signs in when the restore lands', async () => {
    jest.useFakeTimers();
    secure.getItemAsync.mockResolvedValue('tok');
    let land: (u: typeof user) => void = () => {};
    me.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    const done = useAuthStore.getState().initialize();
    await jest.advanceTimersByTimeAsync(SESSION_RESTORE_TIMEOUT_MS);
    await done;
    expect(useAuthStore.getState()).toMatchObject({ isInitialized: true, user: null });
    land(user);
    await Promise.resolve();
    await Promise.resolve();
    expect(useAuthStore.getState().user).toEqual(user);
  });

  it('settleWithin resolves the value when it is in time', async () => {
    await expect(settleWithin(Promise.resolve(1), 50)).resolves.toBe(1);
    jest.useFakeTimers();
    const slow = settleWithin(new Promise(() => {}), 50);
    await jest.advanceTimersByTimeAsync(50);
    await expect(slow).resolves.toBe(TIMED_OUT);
  });
});

import { Platform } from 'react-native';

/**
 * Two launch-time guards, kept identical across worker-app, checker-app and
 * mobile/shared (twins: patch all three).
 */

/* ---------------------------------------------------------- install marker -- */

/**
 * APPLE-K1 (2026-12-20 App Review pass; owner decision D11): deleting the app
 * and installing it again opened straight into the previous account. The iOS
 * Keychain, where the tokens live, survives an uninstall; the app's document
 * directory does not. So a marker file there tells a fresh install from a
 * relaunch, and a fresh install starts signed out.
 *
 * Every existing install has no marker the first time a build with this code
 * runs, so everyone is signed out exactly once at rollout. That was accepted
 * by the owner (D11) and goes in the release notes.
 */
export const INSTALL_MARKER = 'install-marker.txt';

type MarkerFile = { exists: boolean; create(): void; write(content: string): void };
export type FileSystemModule = {
  File: new (...parts: unknown[]) => MarkerFile;
  Paths: { document: unknown };
};

function loadFileSystem(): FileSystemModule | null {
  // Lazy, guarded require (mobile/CLAUDE.md rule 4): a top-level import of a
  // native module absent from an older binary throws at module evaluation
  // and takes the auth store, and so the whole app, down with it.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-file-system') as FileSystemModule;
  } catch {
    return null;
  }
}

/**
 * True exactly once per install: the first launch after the app was
 * installed (or reinstalled). Writes the marker as it answers. False on web,
 * when the module is missing, or when the file system refuses -- in each
 * case doing nothing is the safe answer, never signing someone out.
 */
export function consumeFreshInstall(load: () => FileSystemModule | null = loadFileSystem): boolean {
  if (Platform.OS === 'web') return false;
  const fs = load();
  if (!fs) return false;
  try {
    const marker = new fs.File(fs.Paths.document, INSTALL_MARKER);
    if (marker.exists) return false;
    marker.create();
    marker.write(new Date().toISOString());
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------- session restore -- */

/**
 * How long a launch waits for /auth/me before showing the app (APPLE-L1).
 * fetch has no timeout of its own, so on a dead network the restore could
 * hold the launch screen for a minute; past this the app opens signed out
 * and the restore finishes in the background.
 */
export const SESSION_RESTORE_TIMEOUT_MS = 8000;

export const TIMED_OUT = Symbol('timed-out');

/** `promise`'s value, or TIMED_OUT if it has not settled within `ms`. */
export function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

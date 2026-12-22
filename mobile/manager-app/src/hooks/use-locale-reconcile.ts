import { useEffect, useRef } from 'react';
import { useLocaleStore } from '@hotel-crm/mobile-shared';

/**
 * Applies the signed-in user's stored language (User.preferred_language) once
 * per identity: after auth settles at launch, and again whenever someone else
 * signs in.
 *
 * Until 2026-12-23 the root layout did this once per launch, behind a
 * store-wide `reconciled` flag. On a fresh install the signed-out pass set that
 * flag, so the preference of whoever then signed in was never applied and the
 * app stayed in the phone's language for the whole session. Found on the 1.0.6
 * simulator pass, together with the consent notice arriving in a different
 * language from the buttons under it (see ConsentGate's noticeLanguage).
 *
 * Keyed on identity rather than on the preference itself, so an in-session
 * language pick is not overwritten by a user object that still carries the old
 * value. A null preference keeps the device language (see reconcileFromServer).
 */
export function useLocaleReconcile(
  isInitialized: boolean,
  user: { id: string; preferred_language?: string | null } | null,
): void {
  const reconcileLocale = useLocaleStore((s) => s.reconcileFromServer);
  // Whose preference was last applied: undefined = not yet, null = signed out.
  const reconciledFor = useRef<string | null | undefined>(undefined);
  const userId = user?.id ?? null;
  const preferred = user?.preferred_language ?? null;

  useEffect(() => {
    if (!isInitialized) return;
    if (reconciledFor.current === userId) return;
    reconciledFor.current = userId;
    void reconcileLocale(preferred);
  }, [isInitialized, userId, preferred, reconcileLocale]);
}

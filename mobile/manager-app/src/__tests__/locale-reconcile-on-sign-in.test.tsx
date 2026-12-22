import { renderHook } from '@testing-library/react-native';

import { useLocaleStore } from '@hotel-crm/mobile-shared';
import { useLocaleReconcile } from '@/hooks/use-locale-reconcile';

/**
 * The stored language is applied once per signed-in identity (found
 * 2026-12-23 on the 1.0.6 simulator pass). Before, a fresh install reconciled
 * once while signed out and never again, so whoever signed in next kept the
 * phone's language for the whole session.
 */
type U = { id: string; preferred_language?: string | null } | null;

describe('useLocaleReconcile', () => {
  // Sets `reconciled` exactly as the real store does, so a guard on that flag
  // (the pre-2026-12-23 logic) is exercised faithfully.
  const reconcile = jest.fn(async (_preferred: string | null | undefined) => {
    useLocaleStore.setState({ reconciled: true });
  });
  const original = useLocaleStore.getState().reconcileFromServer;

  beforeEach(() => {
    reconcile.mockClear();
    useLocaleStore.setState({ reconcileFromServer: reconcile, reconciled: false });
  });

  afterAll(() => {
    useLocaleStore.setState({ reconcileFromServer: original });
  });

  it('applies the preference of someone who signs in after a signed-out start', async () => {
    const { rerender } = await renderHook(({ init, user }: { init: boolean; user: U }) => useLocaleReconcile(init, user), {
      initialProps: { init: true, user: null as U },
    });
    expect(reconcile).toHaveBeenLastCalledWith(null);

    await rerender({ init: true, user: { id: 'u1', preferred_language: 'de' } });
    expect(reconcile).toHaveBeenLastCalledWith('de');
    expect(reconcile).toHaveBeenCalledTimes(2);
  });

  it('waits for auth to settle', async () => {
    await renderHook(() => useLocaleReconcile(false, { id: 'u1', preferred_language: 'de' }));
    expect(reconcile).not.toHaveBeenCalled();
  });

  it('does not re-apply for the same person when only the preference value changes', async () => {
    const { rerender } = await renderHook(({ user }: { user: U }) => useLocaleReconcile(true, user), {
      initialProps: { user: { id: 'u1', preferred_language: 'de' } as U },
    });
    await rerender({ user: { id: 'u1', preferred_language: 'en' } });
    expect(reconcile).toHaveBeenCalledTimes(1);
  });

  it('applies again when a different person signs in on the same phone', async () => {
    const { rerender } = await renderHook(({ user }: { user: U }) => useLocaleReconcile(true, user), {
      initialProps: { user: { id: 'u1', preferred_language: 'de' } as U },
    });
    await rerender({ user: null });
    await rerender({ user: { id: 'u2', preferred_language: 'ar' } });
    expect(reconcile.mock.calls.map((c) => c[0])).toEqual(['de', null, 'ar']);
  });
});

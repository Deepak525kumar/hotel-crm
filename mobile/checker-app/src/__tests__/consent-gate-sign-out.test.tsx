import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth-store';
import { ConsentGate } from '@/components/consent/ConsentGate';

/**
 * The consent gate replaces the whole stack, so Settings and its Sign Out
 * cannot be reached from behind it. Until 1.0.6 the gate had no way out: a
 * person who declined, or an App Reviewer who tapped Decline, could only
 * accept, and a shared phone stayed signed in as them (2026-12-23, found while
 * reviewing scenario 11's "recover by signing out").
 */
const originalLogout = useAuthStore.getState().logout;
let logout: jest.Mock;

beforeEach(() => {
  logout = jest.fn(async () => {});
  useAuthStore.setState({ user: { id: 'u1', role: 'checker' } as never, logout: logout as never });
  jest.spyOn(api.consent, 'getGateState').mockResolvedValue({ enforced: true });
  jest.spyOn(api.consent, 'getStatus').mockResolvedValue({ status: 'declined' } as never);
  // No notice text: the wall must still offer a way out without it.
  jest.spyOn(api.consent, 'requestNotice').mockRejectedValue(new Error('offline'));
});

afterEach(() => {
  jest.restoreAllMocks();
  useAuthStore.setState({ user: null, logout: originalLogout });
});

describe('ConsentGate sign-out', () => {
  it('offers Sign Out on the wall and signs the person out', async () => {
    await render(
      <ConsentGate>
        <Text>app content</Text>
      </ConsentGate>,
    );
    const button = await screen.findByTestId('consent-gate-sign-out');
    expect(screen.queryByText('app content')).toBeNull();
    fireEvent.press(button);
    expect(logout).toHaveBeenCalledTimes(1);
  });
});

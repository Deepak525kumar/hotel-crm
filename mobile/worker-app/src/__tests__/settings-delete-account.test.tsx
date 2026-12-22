import { Alert } from 'react-native';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import '@/lib/i18n';

// A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23. Covers the Delete account
// row on Settings: confirm -> request -> local sign-out; cancel -> nothing;
// failure -> stays signed in.

const mockRequestDeletion = jest.fn();
const mockLogout = jest.fn();
const mockReplace = jest.fn();

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<object>('@/lib/api'),
  api: {
    users: { requestDeletion: (reason?: string) => mockRequestDeletion(reason) },
    auth: { requestPasswordReset: jest.fn() },
  },
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, back: jest.fn(), canGoBack: () => false }),
}));
jest.mock('@/stores/auth-store', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({ user: { email: 'worker@hotel.test' }, logout: mockLogout }),
}));
jest.mock('@/hooks/use-theme', () => ({
  useTheme: () => ({ danger: '#B91C1C', backgroundSelected: '#EEEEEE', text: '#000000' }),
}));
jest.mock('@/components/ChatLauncher', () => ({ ORLA_CLEARANCE: 0 }));
jest.mock('@/components/BackLink', () => ({ BackLink: () => null }));
jest.mock('@/components/ThemePicker', () => ({ ThemePicker: () => null }));
jest.mock('@/components/LanguagePicker', () => ({ LanguagePicker: () => null }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Screen = require('@/app/settings').default;

type AlertButton = { text?: string; style?: string; onPress?: () => void };

/** The confirmation dialog is the Alert.alert call that carries a button array. */
type AlertSpy = { mock: { calls: unknown[][] }; mockRestore: () => void };

function confirmationButtons(spy: AlertSpy): AlertButton[] {
  const call = spy.mock.calls.find((c) => Array.isArray(c[2]));
  if (!call) throw new Error('no confirmation dialog was shown');
  return call[2] as AlertButton[];
}

describe('settings: Delete account', () => {
  let alertSpy: AlertSpy;

  beforeEach(() => {
    mockRequestDeletion.mockReset();
    mockLogout.mockReset().mockResolvedValue(undefined);
    mockReplace.mockReset();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    alertSpy.mockRestore();
  });

  it('shows the Delete account row and confirming requests deletion, then signs out', async () => {
    mockRequestDeletion.mockResolvedValue({ id: 'r1', status: 'REQUESTED' });
    await render(<Screen />);

    fireEvent.press(screen.getByText('Delete account'));
    const buttons = confirmationButtons(alertSpy);
    const confirm = buttons.find((b) => b.style === 'destructive');
    expect(confirm).toBeDefined();
    confirm!.onPress!();

    await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1));
    expect(mockRequestDeletion).toHaveBeenCalledTimes(1);
    expect(mockRequestDeletion.mock.invocationCallOrder[0]).toBeLessThan(mockLogout.mock.invocationCallOrder[0]);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  it('cancelling calls nothing', async () => {
    await render(<Screen />);

    fireEvent.press(screen.getByText('Delete account'));
    const cancel = confirmationButtons(alertSpy).find((b) => b.style === 'cancel');
    expect(cancel).toBeDefined();

    expect(mockRequestDeletion).not.toHaveBeenCalled();
    expect(mockLogout).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('a failed request does not log out and says so', async () => {
    mockRequestDeletion.mockRejectedValue(new Error('offline'));
    await render(<Screen />);

    fireEvent.press(screen.getByText('Delete account'));
    confirmationButtons(alertSpy).find((b) => b.style === 'destructive')!.onPress!();

    await waitFor(() =>
      expect(alertSpy).toHaveBeenCalledWith('Your account could not be deleted. Please try again.'),
    );
    expect(mockLogout).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('a second confirm while the first request is in flight sends one request', async () => {
    let finish!: () => void;
    mockRequestDeletion.mockImplementation(() => new Promise<unknown>((resolve) => { finish = () => resolve({}); }));
    await render(<Screen />);

    fireEvent.press(screen.getByText('Delete account'));
    const confirm = confirmationButtons(alertSpy).find((b) => b.style === 'destructive')!;
    confirm.onPress!();
    confirm.onPress!();

    expect(mockRequestDeletion).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1));
  });
});

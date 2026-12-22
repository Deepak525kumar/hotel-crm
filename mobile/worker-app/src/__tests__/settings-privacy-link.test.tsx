import { fireEvent, render, screen } from '@testing-library/react-native';

import '@/lib/i18n';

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


/**
 * A2 (owner D1, 2026-12-23): Settings links to the public privacy policy, which
 * App Review 5.1.1(i) expects to be reachable from inside the app.
 */
describe('Settings: Privacy policy', () => {
  it('opens the public privacy page', async () => {
    const { Linking } = jest.requireActual<typeof import('react-native')>('react-native');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    await render(<Screen />);
    await fireEvent.press(await screen.findByText('Privacy policy'));
    expect(open).toHaveBeenCalledWith('https://deepcleaninghub.de/privacy');
    open.mockRestore();
  });
});

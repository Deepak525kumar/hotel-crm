import { describe, it, expect, jest, beforeEach } from '@jest/globals';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Colors } from '@/constants/theme';

const mockLogin = jest.fn<(...args: any[]) => Promise<any>>();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useSegments: () => [],
}));

jest.mock('@/stores/auth-store', () => ({
  useAuthStore: () => ({ login: mockLogin, isLoading: false }),
  RoleNotAllowedError: class RoleNotAllowedError extends Error {},
}));

jest.mock('@/lib/api', () => {
  class ApiError extends Error {
    code: string;
    status: number;
    isFallbackMessage: boolean;
    retryAfterSeconds?: number;
    constructor(code: string, message: string, status: number, isFallbackMessage = false) {
      super(message);
      this.code = code;
      this.status = status;
      this.isFallbackMessage = isFallbackMessage;
    }
  }
  return { api: { auth: { requestPasswordReset: jest.fn() } }, ApiError };
});

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LoginScreen = require('@/app/(auth)/login').default;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ApiError } = require('@/lib/api');

function fields(s: any) {
  return {
    email: s.getByPlaceholderText(/auth\.email/),
    password: s.getByPlaceholderText(/auth\.passwordPlaceholder/),
  };
}

beforeEach(() => {
  mockLogin.mockReset();
});

describe('login screen', () => {
  // UI-1 (2026-12-23): the Sign In button was a near-white panel with dark text.
  it('paints Sign In as the filled primary action', async () => {
    const s = await render(<LoginScreen />);
    const button = s.getByRole('button', { name: /sign in|auth\.signIn/i });
    expect(button).toBeTruthy();
    expect(StyleSheet.flatten(button.props.style).backgroundColor).toBe(Colors.light.primary);
  });

  // CK-6 (2026-12-23): a malformed email reached the server and came back as
  // "Request body validation failed".
  it('refuses a malformed email before sending it, with a translated message', async () => {
    const s = await render(<LoginScreen />);
    const { email, password } = fields(s);
    await fireEvent.changeText(email, 'not-an-email');
    await fireEvent.changeText(password, 'secret');
    await fireEvent.press(s.getByRole('button', { name: /sign in|auth\.signIn/i }));
    await waitFor(() => expect(s.getByText(/login failed|auth\.loginFailed/i)).toBeTruthy());
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('shows a translated message, not the raw server text, for a validation error', async () => {
    mockLogin.mockRejectedValue(new ApiError('VALIDATION_ERROR', 'Request body validation failed', 422));
    const s = await render(<LoginScreen />);
    const { email, password } = fields(s);
    await fireEvent.changeText(email, 'ok@example.com');
    await fireEvent.changeText(password, 'secret');
    await fireEvent.press(s.getByRole('button', { name: /sign in|auth\.signIn/i }));
    await waitFor(() => expect(s.getByText(/login failed|auth\.loginFailed/i)).toBeTruthy());
    expect(s.queryByText(/Request body validation failed/)).toBeNull();
  });

  it('still shows the server message for a wrong password', async () => {
    mockLogin.mockRejectedValue(new ApiError('INVALID_CREDENTIALS', 'Invalid credentials', 401));
    const s = await render(<LoginScreen />);
    const { email, password } = fields(s);
    await fireEvent.changeText(email, 'ok@example.com');
    await fireEvent.changeText(password, 'wrong');
    await fireEvent.press(s.getByRole('button', { name: /sign in|auth\.signIn/i }));
    await waitFor(() => expect(s.getByText('Invalid credentials')).toBeTruthy());
  });
});

import { fireEvent, render, screen } from '@testing-library/react-native';

import { useAuthStore } from '@hotel-crm/mobile-shared';

import Login from '@/app/(auth)/login';

/**
 * C7, 2026-12-20 full-traversal audit: the manager app's sign-in sent empty
 * fields to the server (a generic failure came back), kept a stale error on
 * screen while the manager corrected the field, and its labels were English
 * literals in every language. The worker and checker apps already guarded
 * and translated.
 */
const login = jest.fn();

beforeEach(() => {
  login.mockReset();
  useAuthStore.setState({ login } as never);
});

describe('manager sign-in', () => {
  it('does not call the server with an empty field, and says why', async () => {
    await render(<Login />);
    await fireEvent.changeText(screen.getByLabelText('Email'), 'mona@example.invalid');
    await fireEvent.press(screen.getByText('Sign In'));
    expect(login).not.toHaveBeenCalled();
    expect(screen.getByText('Email and password are required.')).toBeTruthy();
  });

  it('clears the error as soon as the manager edits a field', async () => {
    await render(<Login />);
    await fireEvent.press(screen.getByText('Sign In'));
    expect(screen.getByText('Email and password are required.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Password'), 'x');
    expect(screen.queryByText('Email and password are required.')).toBeNull();
  });

  it('signs in with the email trimmed', async () => {
    login.mockResolvedValue(undefined);
    await render(<Login />);
    await fireEvent.changeText(screen.getByLabelText('Email'), '  mona@example.invalid ');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'secret');
    await fireEvent.press(screen.getByText('Sign In'));
    expect(login).toHaveBeenCalledWith('mona@example.invalid', 'secret');
  });
});

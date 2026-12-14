import { fireEvent, render, screen } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { api, useAuthStore, useChatbotStore } from '@hotel-crm/mobile-shared';

import More from '@/app/(app)/more';

// Owner 2026-12-14: More should be "good looking and easier and simple".
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
const { router } = jest.requireMock('expo-router') as { router: { push: jest.Mock } };

beforeEach(() => {
  jest.spyOn(api.notifications, 'list').mockResolvedValue([] as never);
  useAuthStore.setState({
    user: { id: 'u1', first_name: 'Mona', last_name: 'Beispiel', email: 'm@example.invalid', role: 'manager', scope_hotel_id: 'h1', scope_hotel_group_id: null } as never,
  });
  useChatbotStore.setState({ available: false, probe: async () => {} } as never);
  router.push.mockClear();
});

const renderMore = () =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <More />
    </SWRConfig>
  );

describe('More tab', () => {
  it('shows who is signed in, opening Profile', async () => {
    await renderMore();
    await fireEvent.press(screen.getByLabelText(/Mona Beispiel/));
    expect(router.push).toHaveBeenCalledWith('/(app)/profile');
  });

  it('opens the room board from its quick tile', async () => {
    await renderMore();
    await fireEvent.press(screen.getByTestId('quick-/housekeeping'));
    expect(router.push).toHaveBeenCalledWith('/housekeeping');
  });

  it('folds the tiles into the results while searching, so nothing shows twice', async () => {
    await renderMore();
    await fireEvent.changeText(screen.getByLabelText(/search/i), 'occupancy');
    expect(screen.queryByTestId('quick-/housekeeping')).toBeNull();
    expect(screen.getAllByRole('button').some((b) => b.props.accessibilityLabel && /housekeeping|room/i.test(b.props.accessibilityLabel))).toBe(true);
  });
});

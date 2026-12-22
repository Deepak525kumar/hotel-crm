import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { ToastProvider, api } from '@hotel-crm/mobile-shared';

import NewBroadcast from '@/app/requests/new-broadcast';

/**
 * MA-BC-1 / MA-BC-2, 2026-12-20 full-traversal audit: raising a broadcast
 * toasted "Updated" whether it reached ten people or none, so a shift nobody
 * could take looked published like any other. The server now says how many
 * it reached; zero is a warning, anything else "Published".
 */
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  router: { replace: (...a: unknown[]) => mockReplace(...a), back: jest.fn(), push: jest.fn() },
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ hotel_id: 'h1', shift_date: '2026-12-24', shift_start_time: '08:00', shift_end_time: '16:00' }),
}));

const created = (eligible: number | undefined) => ({ id: 'b1', status: 'OPEN', eligible_count: eligible });

beforeEach(() => {
  mockReplace.mockClear();
  jest.spyOn(api.crm, 'hotels').mockResolvedValue([{ id: 'h1', name: 'Adlon' }] as never);
});

const renderForm = () =>
  render(
    <ToastProvider>
      <SWRConfig value={{ provider: () => new Map() }}>
        <NewBroadcast />
      </SWRConfig>
    </ToastProvider>
  );

describe('raising a broadcast says whether it reached anyone', () => {
  it('warns when nobody can take it', async () => {
    jest.spyOn(api.workRequests, 'createBroadcast').mockResolvedValue(created(0) as never);
    await renderForm();
    await fireEvent.press(await screen.findByText('Save'));
    expect(await screen.findByText(/nobody can take it yet/)).toBeTruthy();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/request/b1'));
  });

  it('says "Published" when it reached people', async () => {
    jest.spyOn(api.workRequests, 'createBroadcast').mockResolvedValue(created(3) as never);
    await renderForm();
    await fireEvent.press(await screen.findByText('Save'));
    expect(await screen.findByText('Published')).toBeTruthy();
    expect(screen.queryByText('Updated')).toBeNull();
  });
});

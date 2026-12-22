import { describe, it, expect, jest } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ORLA_CLEARANCE } from '@/components/ChatLauncher';

/**
 * W-R20 (2026-12-20 traversal; fixed 2026-12-23): the floating Orla button
 * covered the last row of the scrolling screens it floats over. A screen
 * clears it by padding its scroll container by ORLA_CLEARANCE, so these tests
 * render the real screen and read the padding off its scroll container.
 */
const mockLeaderboard = jest.fn<() => Promise<unknown>>();
jest.mock('@/lib/api', () => ({
  api: { quality: { leaderboard: () => mockLeaderboard() } },
}));
jest.mock('@/components/NotificationBell', () => ({ NotificationBell: () => null }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
// ChatLauncher is imported for its constant; its store imports need no real api.
jest.mock('@/stores/auth-store', () => ({ useAuthStore: () => null }));
jest.mock('@/stores/chatbot-store', () => ({ useChatbotStore: () => ({ available: null, probe: () => {} }) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const LeaderboardScreen = require('@/app/(app)/leaderboard').default;

function scrollPadding(root: any): number[] {
  const containers = root.queryAll((n: any) => n.props?.contentContainerStyle != null);
  return containers.map((n: any) => StyleSheet.flatten(n.props.contentContainerStyle).paddingBottom ?? 0);
}

describe('Orla clearance on scrolling screens', () => {
  it('reserves ORLA_CLEARANCE below the list when there are no entries', async () => {
    mockLeaderboard.mockResolvedValue([]);
    const { root } = await render(<LeaderboardScreen />);
    await waitFor(() => expect(mockLeaderboard).toHaveBeenCalled());
    expect(screen.queryByText(/Beispiel/)).toBeNull();
    const paddings = scrollPadding(root);
    expect(paddings.length).toBeGreaterThan(0);
    for (const p of paddings) expect(p).toBeGreaterThanOrEqual(ORLA_CLEARANCE);
  });

  it('keeps the clearance once there are entries to scroll past', async () => {
    mockLeaderboard.mockResolvedValue([
      { id: 'e1', worker_id: 'w1', average_score: 90, rating_tier: null, total_ratings: 1,
        total_assignments: 1, completion_rate: 100, on_time_rate: 100, worker_cancellations: 0,
        worker: { id: 'w1', first_name: 'Ada', last_name: 'Beispiel' } },
    ]);
    const { root } = await render(<LeaderboardScreen />);
    await waitFor(() => expect(screen.getByText(/Ada/)).toBeTruthy());
    for (const p of scrollPadding(root)) expect(p).toBeGreaterThanOrEqual(ORLA_CLEARANCE);
  });
});

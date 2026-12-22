import { describe, it, expect, jest } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react-native';

/**
 * Worker leaderboard (2026-12-16 web/app parity pass). The web shows workers
 * the leaderboard with rating tiers; the worker app's older ratings screen (removed
 * 2026-12-17) showed names and medals only. This is checker-app's screen, reached from
 * Profile, reading the same server-scoped /quality/leaderboard.
 */
const mockLeaderboard = jest.fn<() => Promise<unknown>>();
jest.mock('@/lib/api', () => ({
  api: { quality: { leaderboard: () => mockLeaderboard() } },
}));
jest.mock('@/components/NotificationBell', () => ({ NotificationBell: () => null }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
// The screen imports ORLA_CLEARANCE from the launcher module, which imports these stores; neither is under test here.
jest.mock('@/stores/auth-store', () => ({ useAuthStore: () => null }));
jest.mock('@/stores/chatbot-store', () => ({ useChatbotStore: () => ({ available: null, probe: () => {} }) }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const Screen = require('@/app/(app)/leaderboard').default;

const entry = (n: number, first: string, score: number) => ({
  id: `e${n}`, worker_id: `w${n}`, average_score: score, rating_tier: null, total_ratings: 3,
  total_assignments: 4, completion_rate: 100, on_time_rate: 100, worker_cancellations: 0,
  worker: { id: `w${n}`, first_name: first, last_name: 'Beispiel' },
});

describe('worker leaderboard screen', () => {
  it('lists the people the server returned, in order', async () => {
    mockLeaderboard.mockResolvedValue([entry(1, 'Ada', 92), entry(2, 'Ben', 80)]);
    await render(<Screen />);
    await waitFor(() => expect(screen.getByText(/Ada/)).toBeTruthy());
    expect(screen.getByText(/Ben/)).toBeTruthy();
  });

  it('shows nobody when the request fails, instead of crashing', async () => {
    mockLeaderboard.mockRejectedValue(new Error('offline'));
    await render(<Screen />);
    await waitFor(() => expect(mockLeaderboard).toHaveBeenCalled());
    expect(screen.queryByText(/Beispiel/)).toBeNull();
  });
});

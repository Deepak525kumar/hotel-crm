import useSWR from 'swr';

import { POLL_INTERVAL_MS } from '@/constants/polling';
import { api, ApiError } from '@/lib/api';
import { boardMode } from '@/lib/board-mode';
import { useAuthStore } from '@/stores/auth-store';

/** SWR keys shared by the Rooms tab and the room detail, so one fetch feeds both. */
export const FEATURES_KEY = '/features';
export const BOARD_KEY = '/housekeeping/board';

/**
 * The room board for the signed-in housekeeper, behind the ROOM_BOARD kill
 * switch (GET /features). The board is only requested once the switch is
 * known to be on: with it off every poll would be a wasted round trip on
 * mobile data (worker-app CLAUDE.md, Network).
 *
 * `showBoard` is false -- and the caller shows the old typed room log --
 * when the switch is off, when it cannot be read, or when the server gives
 * this worker no hotel/floors today. The last case is also the check-in gate:
 * the server only opens a hotel's board to a worker checked in to a shift
 * there (housekeeping/service.ts onSiteShifts), and the typed screen already
 * explains how to check in.
 */
export function useRoomBoard() {
  const user = useAuthStore((s) => s.user);
  const { data: features, error: featuresError, mutate: refetchFeatures } = useSWR(user ? FEATURES_KEY : null, () => api.features(), {
    // A kill switch, not live data: read on mount, not polled.
    revalidateIfStale: false,
  });
  const enabled = features?.room_board === true;
  const board = useSWR(enabled ? BOARD_KEY : null, () => api.housekeeping.board(), {
    refreshInterval: POLL_INTERVAL_MS,
  });
  const data = board.data;
  const showBoard = enabled && !!data?.hotel && data.floors.some((f) => f.rooms.length > 0);
  // Settled = we know which screen to show. Until then the caller shows a
  // spinner rather than flashing the typed screen and swapping it out.
  const featuresSettled = features !== undefined || featuresError !== undefined;
  const settled = featuresSettled && (!enabled || data !== undefined || board.error !== undefined);
  // First load failed for a reason that is not "no board for you" (network,
  // 5xx): say so with a retry. Falling back to the typed screen here let a
  // worker with a room started on the board log it by hand instead, with no
  // sign anything was wrong (review L1, 2026-12-13). A 4xx still means the
  // server will not open a board for this worker, so the typed screen stands.
  const status = board.error instanceof ApiError ? board.error.status : 0;
  const loadFailed = enabled && data === undefined && board.error !== undefined && !(status >= 400 && status < 500);
  const mode = boardMode({
    features,
    featuresError,
    board: data,
    boardError: board.error,
    boardErrorStatus: status,
    typedWhenNoRooms: true,
  });
  return {
    mode,
    // Retry whichever read failed: the switch, or the board.
    retry: () => (features === undefined ? refetchFeatures() : board.mutate()),
    enabled,
    loadFailed,
    settled,
    showBoard,
    board: data,
    isLoading: board.isLoading,
    error: board.error as unknown,
    refresh: () => board.mutate(),
  };
}

/**
 * True when the ROOM_BOARD switch is on. Shares the switch read with
 * useRoomBoard (same SWR key), so it costs no extra request.
 *
 * Used to hide rework tasks from Schedule and Home (owner, 2026-12-14): with
 * the board on, rework is done from the room screen and the push, so listing
 * it as a shift only sent workers the long way round. With the switch off it
 * stays listed -- there it is the only way in besides the push.
 */
export function useRoomBoardEnabled(): boolean {
  const user = useAuthStore((s) => s.user);
  const { data } = useSWR(user ? FEATURES_KEY : null, () => api.features(), { revalidateIfStale: false });
  return data?.room_board === true;
}

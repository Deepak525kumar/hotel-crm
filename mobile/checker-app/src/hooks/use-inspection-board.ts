import useSWR from 'swr';

import { POLL_INTERVAL_MS } from '@/constants/polling';
import { api, ApiError } from '@/lib/api';
import { orderInspectionBoard } from '@/lib/board-inspection';
import { boardMode } from '@/lib/board-mode';
import { useAuthStore } from '@/stores/auth-store';

/** Shared by the board and the room check screen, so opening a room costs no request. */
export const FEATURES_KEY = '/features';
export const INSPECTION_BOARD_KEY = '/housekeeping/board?status=INSPECTION';

/**
 * The checker's room board (ROOM_BOARD_PLAN step 5), mirroring worker-app's
 * use-room-board.ts:
 *  - behind the ROOM_BOARD kill switch; the board is only requested once the
 *    switch is known to be on (mobile data, checker-app CLAUDE.md Network);
 *  - `showBoard` false -> the caller shows the old room picker, unchanged:
 *    switch off or unreadable, no hotel today (the server only opens a board
 *    to a checker checked in at that hotel, or the checker is at several
 *    hotels at once), or nothing waiting for a check. The last case falls
 *    back on purpose until cutover: the old picker also lists rooms logged by
 *    hand on the typed screen, which this board cannot check;
 *  - a first-load failure that is not a 4xx shows a retry rather than
 *    silently swapping screens (worker review L1, 2026-12-13). A 4xx means the
 *    server will not open a board for this checker, so the old picker stands.
 */
export function useInspectionBoard() {
  const user = useAuthStore((s) => s.user);
  const { data: features, error: featuresError, mutate: refetchFeatures } = useSWR(user ? FEATURES_KEY : null, () => api.features(), {
    revalidateIfStale: false,
  });
  const enabled = features?.room_board === true;
  const board = useSWR(enabled ? INSPECTION_BOARD_KEY : null, () => api.housekeeping.board({ status: 'INSPECTION' }), {
    refreshInterval: POLL_INTERVAL_MS,
  });
  const data = board.data;
  const showBoard = enabled && !!data?.hotel && orderInspectionBoard(data).length > 0;
  const featuresSettled = features !== undefined || featuresError !== undefined;
  const settled = featuresSettled && (!enabled || data !== undefined || board.error !== undefined);
  const status = board.error instanceof ApiError ? board.error.status : 0;
  const loadFailed = enabled && data === undefined && board.error !== undefined && !(status >= 400 && status < 500);
  const mode = boardMode({
    features,
    featuresError,
    board: data,
    boardError: board.error,
    boardErrorStatus: status,
    typedWhenNoRooms: false,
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
    refresh: () => board.mutate(),
  };
}

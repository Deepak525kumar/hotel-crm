import type { ReworkBoardState } from '@/lib/rework-visibility';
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
 * Rework task ids the worker can reach from today's room board. Home and
 * Schedule hide exactly these (owner, 2026-12-14: rework is done from the
 * room screen, not as a shift) -- and nothing else. Review 2026-12-14: hiding
 * every rework whenever the board was on left a rework with no way in when
 * its room was not on today's board (sent back after midnight, or a hotel
 * still on the typed log). Shares the board's SWR key, so no extra request.
 * See lib/rework-visibility.ts for what happens before the board answers.
 */
export function useReworkOnBoard(): ReworkBoardState {
  const user = useAuthStore((s) => s.user);
  const { data: features, error: featuresError } = useSWR(user ? FEATURES_KEY : null, () => api.features(), {
    revalidateIfStale: false,
  });
  const boardOn = features?.room_board === true;
  const { data, error } = useSWR(boardOn ? BOARD_KEY : null, () => api.housekeeping.board(), {
    refreshInterval: POLL_INTERVAL_MS,
  });
  const ids = new Set<string>();
  for (const f of data?.floors ?? []) for (const r of f.rooms) if (r.rework_assignment_id) ids.add(r.rework_assignment_id);
  const featuresKnown = features !== undefined || featuresError !== undefined;
  const decided = featuresKnown && (!boardOn || data !== undefined || error !== undefined);
  return { decided, boardOn, hasHotel: !!data?.hotel, failed: data === undefined && error !== undefined, ids };
}

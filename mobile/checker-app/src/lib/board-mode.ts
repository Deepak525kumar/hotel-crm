/**
 * Which screen the room board's entry point shows. One pure function so the
 * rule is tested rather than spread across three conditionals.
 *
 * WHY THIS EXISTS (2026-12-14, owner report): "the new UI for worker and
 * checker are switching to the old UI in between the usage". The old hooks
 * fell back to the old typed screens whenever the board was not showable:
 * before check-in, after check-out, on one failed request, and -- in the
 * checker app -- every time nothing was waiting for a check. So the screen
 * swapped back and forth as rooms were finished and checked.
 *
 * Now, with the ROOM_BOARD switch on, the old screens come back only for a
 * worker at a hotel that has no room list yet (`typed`). Every other case
 * is the board, a "check in first" message, a spinner, or a retry. Turning
 * the switch off (`off`) is still the whole rollback to the old screens.
 */
export type BoardMode = 'loading' | 'failed' | 'off' | 'checkin' | 'board' | 'typed';

interface BoardLike {
  hotel: unknown;
  floors: { rooms: unknown[] }[];
}

export function boardMode(input: {
  features: { room_board?: boolean } | undefined;
  featuresError: unknown;
  board: BoardLike | undefined;
  boardError: unknown;
  /** HTTP status of boardError, 0 when it is not an HTTP error. */
  boardErrorStatus: number;
  /** worker-app: a checked-in hotel with no room list keeps the typed log. */
  typedWhenNoRooms: boolean;
}): BoardMode {
  const { features, featuresError, board, boardError, boardErrorStatus, typedWhenNoRooms } = input;
  if (features === undefined) return featuresError !== undefined ? 'failed' : 'loading';
  if (features.room_board !== true) return 'off';
  if (board === undefined) {
    if (boardError === undefined) return 'loading';
    // 403 is the server refusing a board to this person: not on site. Any
    // other error (401 session expired, 5xx, network) is a failure with a
    // retry -- review 2026-12-14 found a 401 told a worker to check in.
    return boardErrorStatus === 403 ? 'checkin' : 'failed';
  }
  // No hotel = not checked in to a shift (housekeeping/service.ts onSiteShifts).
  if (!board.hotel) return 'checkin';
  if (typedWhenNoRooms && !board.floors.some((f) => f.rooms.length > 0)) return 'typed';
  return 'board';
}

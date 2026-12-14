/**
 * Whether Home or Schedule hides a row because its rework is done from the
 * room board instead (owner, 2026-12-14: "Hide them").
 *
 * - `decided` is false until we know: the features switch has not loaded, or
 *   the board is on and has not answered yet. Until then a rework row is held
 *   back -- it used to appear and vanish a moment later (review 2026-12-14).
 * - Board switched off: rework is a shift-list item, as before the board.
 * - Board on, NOT checked in (the board has no hotel): hidden. Reported
 *   2026-12-14 as "rework is still being shown in the schedule tab": the
 *   earlier rule hid only rework whose room was on the board, and a worker
 *   who has not checked in has an empty board, so every rework showed. It
 *   cannot be done before check-in anyway; the Rooms tab says to check in,
 *   and the room then appears there marked "Rework needed".
 * - Checked in: hidden when its room is on the board; shown only when it is
 *   not (a hotel still on the typed log), so it is never unreachable.
 * - Board failed to load: shown, for the same reason.
 */
export type ReworkBoardState = {
  decided: boolean;
  boardOn: boolean;
  /** The board answered with a hotel, i.e. the worker is checked in. */
  hasHotel: boolean;
  failed: boolean;
  ids: ReadonlySet<string>;
};

export function isHiddenRework(
  row: { id: string; rework_of_assignment_id?: string | null },
  state: ReworkBoardState
): boolean {
  if (!row.rework_of_assignment_id) return false;
  if (!state.decided) return true;
  if (!state.boardOn || state.failed) return false;
  if (!state.hasHotel) return true;
  return state.ids.has(row.id);
}

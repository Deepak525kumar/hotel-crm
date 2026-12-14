/**
 * Whether Home or Schedule hides a row because its rework is done from the
 * room board instead (owner, 2026-12-14).
 *
 * `decided` is false until we know: the features switch has not loaded, or
 * the board is on and has not answered yet. Until then a rework row is held
 * back -- it used to appear and vanish a moment later as the board arrived
 * (review 2026-12-14). Once decided, only rework whose room is on today's
 * board is hidden; a board that failed to load counts as decided with no
 * ids, so the rework stays reachable from the shift list.
 */
export type ReworkBoardState = { decided: boolean; ids: ReadonlySet<string> };

export function isHiddenRework(
  row: { id: string; rework_of_assignment_id?: string | null },
  state: ReworkBoardState
): boolean {
  if (!row.rework_of_assignment_id) return false;
  if (!state.decided) return true;
  return state.ids.has(row.id);
}

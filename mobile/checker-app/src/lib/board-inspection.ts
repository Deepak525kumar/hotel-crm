import type { Board, BoardRoom } from '@/types/api';
import { INSPECTION_CHECKLIST_ITEMS, type InspectionChecklistItem } from '@/lib/inspection-checklist';
import type { InspectionOutcome } from '@/lib/inspection-outcome';

/**
 * Room board inspection (ROOM_BOARD_PLAN step 5, owner decisions 2026-12-13).
 *
 * Pure on purpose -- this project's jest config collects logic from `.test.ts`,
 * so a rule left in a component is untested by construction.
 *
 * Score rule (owner): the checker ticks the items that are OK, and the score is
 * round(100 x ticked / shown). There is no manual score on this path. The
 * server computes the same number itself from `criteria_scores`
 * (backend quality/inspection-checklist.ts scoreFromTicks) and IGNORES any
 * `score` field on a room_day_id request -- so this app does not send one: a
 * client score would only be a second number that could disagree.
 */

export type Ticks = Partial<Record<InspectionChecklistItem, boolean>>;

/** Live score shown while ticking. Every shown item counts; unticked = 0. */
export function tickScore(ticks: Ticks, shown: readonly InspectionChecklistItem[] = INSPECTION_CHECKLIST_ITEMS): number {
  if (shown.length === 0) return 0;
  const ticked = shown.filter((item) => ticks[item] === true).length;
  return Math.round((100 * ticked) / shown.length);
}

/**
 * The verdict the server will derive from that score (quality/service.ts
 * recordInspection: >= 70 PASSED, >= 40 NEEDS_REWORK, else FAILED). Same cuts
 * as the rating tiers (rating-tiers.ts), so the label beside the live score
 * never contradicts what lands in History. A "Send back" is recorded as
 * NEEDS_REWORK whatever the score -- the decision wins over the derivation.
 */
export type ScoreVerdict = 'PASSED' | 'NEEDS_REWORK' | 'FAILED';
export function scoreVerdict(score: number): ScoreVerdict {
  if (score >= 70) return 'PASSED';
  if (score >= 40) return 'NEEDS_REWORK';
  return 'FAILED';
}

/** Every SHOWN item, ticked = 100 and unticked = 0 -- the only values the server accepts here. */
export function criteriaFromTicks(
  ticks: Ticks,
  shown: readonly InspectionChecklistItem[] = INSPECTION_CHECKLIST_ITEMS
): Record<string, 0 | 100> {
  return Object.fromEntries(shown.map((item) => [item, ticks[item] === true ? 100 : 0]));
}

export type BoardInspectionProblem = 'NO_PHOTO' | 'NO_NOTES';

/**
 * Why this submit must not go out, checked before any upload starts: finding
 * out after several megabytes over hotel wifi is the expensive way. The server
 * enforces both too and stays authoritative.
 */
export function boardInspectionProblem(input: {
  outcome: InspectionOutcome;
  photoCount: number;
  comment: string;
}): BoardInspectionProblem | null {
  if (input.photoCount < 1) return 'NO_PHOTO';
  if (input.outcome === 'rework' && input.comment.trim() === '') return 'NO_NOTES';
  return null;
}

/**
 * The exact non-file multipart fields of a board check, in order.
 *
 * Deliberately absent: score, worker_id, assignment_id, room_number,
 * room_log_id. The server resolves room, cleaner and shift from room_day_id
 * and ignores those fields on this path; sending them anyway would only hand a
 * stale value from this screen a chance to look authoritative in a log.
 *
 * The comment doubles as the rework notes, as on the rating screen
 * (inspection-outcome.ts explains why one box, not two). `rework_notes` is sent
 * explicitly on a send-back rather than relying on the server's
 * comment-fallback, so the notes the cleaner receives are the ones the checker
 * was asked for.
 */
export function boardInspectionFields(input: {
  roomDayId: string;
  ticks: Ticks;
  outcome: InspectionOutcome;
  comment: string;
  shown?: readonly InspectionChecklistItem[];
}): [string, string][] {
  const comment = input.comment.trim();
  const fields: [string, string][] = [
    ['room_day_id', input.roomDayId],
    ['criteria_scores', JSON.stringify(criteriaFromTicks(input.ticks, input.shown))],
    ['outcome', input.outcome],
  ];
  if (comment) fields.push(['comment', comment]);
  if (input.outcome === 'rework' && comment) fields.push(['rework_notes', comment]);
  return fields;
}

/**
 * Whether this tile can be checked through room_day_id.
 *
 * Not every INSPECTION tile can: the server also shows a room a cleaner logged
 * by hand on the old typed screen as INSPECTION (`from_typed_log`), and such a
 * room either has no RoomDay at all or one that is not itself in INSPECTION --
 * a room_day_id check of it is refused with 409. Those go through the old room
 * picker, which lists typed logs and links the check by room_log_id.
 */
export function isBoardCheckable(r: BoardRoom): r is BoardRoom & { room_day_id: string } {
  return r.cleaning_status === 'INSPECTION' && !!r.room_day_id && !r.from_typed_log;
}

/**
 * The checker's board: INSPECTION rooms by floor (server floor order), oldest
 * finished first within a floor -- the room that has waited longest is the one
 * a guest is most likely to be standing outside. Unknown finish times sort
 * last. Ties keep server order, so a poll never reshuffles tiles under a thumb.
 */
export function orderInspectionBoard(board: Pick<Board, 'floors'>): { id: string; name: string; rooms: BoardRoom[] }[] {
  const at = (r: BoardRoom) => (r.cleaning_finished_at ? Date.parse(r.cleaning_finished_at) : Number.POSITIVE_INFINITY);
  return board.floors
    .map((f) => ({
      id: f.id,
      name: f.name,
      rooms: f.rooms
        .filter((r) => r.cleaning_status === 'INSPECTION')
        .map((r, i) => ({ r, i }))
        .sort((a, b) => at(a.r) - at(b.r) || a.i - b.i)
        .map(({ r }) => r),
    }))
    .filter((f) => f.rooms.length > 0);
}

/** A room on the board by its RoomDay id. */
export function findRoomDay(board: Pick<Board, 'floors'> | undefined, roomDayId: string): { room: BoardRoom; floor: string } | null {
  for (const f of board?.floors ?? []) {
    const room = f.rooms.find((r) => r.room_day_id === roomDayId);
    if (room) return { room, floor: f.name };
  }
  return null;
}

/** Whole minutes from Start to Finish; twin of worker-app's room-board-order.ts. */
export function cleaningMinutes(room: { cleaning_started_at: string | null; cleaning_finished_at: string | null }): number | null {
  if (!room.cleaning_started_at || !room.cleaning_finished_at) return null;
  const ms = Date.parse(room.cleaning_finished_at) - Date.parse(room.cleaning_started_at);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.max(1, Math.round(ms / 60000));
}

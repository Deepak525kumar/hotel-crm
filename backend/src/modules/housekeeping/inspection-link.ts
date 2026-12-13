import { RoomCleaningStatus, RoomStatusSource } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import type { DatabaseTransaction } from '../../lib/db.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';

/**
 * The seam between a checker's inspection and the room board
 * (ROOM_BOARD_PLAN step 5, ADR-076, 2026-12-13).
 *
 * Lives in housekeeping because RoomDay is housekeeping's table: quality calls
 * these, inside ITS transaction, so the verification and the room's status
 * commit or roll back together. One-directional like quality -> rooms: this
 * file imports nothing from quality.
 *
 * Rework, as built:
 *  - "Send back" moves the room INSPECTION -> UNCLEAN and KEEPS cleaned_by_id.
 *    That is deliberate: startRoom only claims an UNCLEAN room with no
 *    cleaner, so no colleague can take the room over, and the board shows it
 *    as the original cleaner's ("mine"). The cleaner does NOT press Start on
 *    the board for it; they do it through the existing rework task (ADR-069
 *    linked assignment), which already carries the notes, the push, the
 *    20-minute clock and the photo requirement.
 *  - completeRework() then calls returnFromRework(), which moves the room
 *    back to INSPECTION for the checker.
 *  - A manager can still release such a room with a direct UNCLEAN status
 *    (setStatus clears cleaned_by_id); returnFromRework is then a no-op.
 */

export interface BoardInspectionTarget {
  room_day_id: string;
  hotel_id: string;
  room_number: string;
  room_log_id: string;
  cleaned_by_id: string | null;
  log: { assignment_id: string; worker_id: string; day: Date };
}

/** Read-only resolve before the upload; the status is re-checked in the tx. */
export async function resolveRoomDayForInspection(
  prisma: PrismaClient,
  roomDayId: string
): Promise<BoardInspectionTarget> {
  const row = await prisma.roomDay.findUnique({
    where: { id: roomDayId },
    include: {
      room: { select: { number: true } },
      room_log: { select: { id: true, assignment_id: true, worker_id: true, day: true } },
    },
  });
  if (!row) throw new NotFoundError('Room not found');
  if (row.cleaning_status !== RoomCleaningStatus.INSPECTION) {
    throw new ConflictError(`Room ${row.room.number} is not waiting for inspection`);
  }
  if (!row.room_log) {
    // Finish always links a log before INSPECTION, so this is a row a manager
    // or a bug put there. Refused rather than guessed: without the log there
    // is no shift to attribute the check to.
    throw new ValidationError(`Room ${row.room.number} has no cleaning record to inspect`);
  }
  return {
    room_day_id: row.id,
    hotel_id: row.hotel_id,
    room_number: row.room.number,
    room_log_id: row.room_log.id,
    cleaned_by_id: row.cleaned_by_id,
    log: { assignment_id: row.room_log.assignment_id, worker_id: row.room_log.worker_id, day: row.room_log.day },
  };
}

/**
 * INSPECTION -> CLEAN (complete) or UNCLEAN (rework), as a compare-and-swap.
 * Two checkers submitting the same room: exactly one matches, the other's
 * transaction is aborted by the throw -- verification, rework assignment and
 * notification included.
 */
export async function markRoomInspected(
  tx: DatabaseTransaction,
  roomDayId: string,
  outcome: 'complete' | 'rework',
  actorId: string
): Promise<void> {
  const now = new Date();
  const to = outcome === 'rework' ? RoomCleaningStatus.UNCLEAN : RoomCleaningStatus.CLEAN;
  const moved = await tx.roomDay.updateMany({
    where: { id: roomDayId, cleaning_status: RoomCleaningStatus.INSPECTION },
    data: {
      cleaning_status: to,
      // Set, so an occupancy re-save never overwrites a checker's decision.
      status_changed_by_id: actorId,
      status_changed_at: now,
      // Rework: cleaned_by_id is KEPT (see the header); the finished time is
      // cleared so the board does not show the rejected attempt as done.
      ...(outcome === 'rework' ? { cleaning_finished_at: null } : {}),
    },
  });
  if (moved.count === 0) {
    throw new ConflictError('This room has already been checked');
  }
  await tx.roomStatusEvent.create({
    data: { room_day_id: roomDayId, from_status: RoomCleaningStatus.INSPECTION, to_status: to, actor_id: actorId, source: RoomStatusSource.APP },
  });
}

/**
 * Rework done -> the room is back in the checker's queue. No-op for checks
 * that never came from the board (no RoomDay linked through the RoomLog), for
 * a room a manager has since released or re-set, and for a room held by
 * anyone other than the rework worker.
 */
export async function returnRoomFromRework(
  tx: DatabaseTransaction,
  verificationId: string,
  reworkWorkerId: string
): Promise<string | null> {
  const row = await tx.roomDay.findFirst({
    where: {
      room_log: { verification_id: verificationId },
      cleaning_status: RoomCleaningStatus.UNCLEAN,
      cleaned_by_id: reworkWorkerId,
    },
    select: { id: true },
  });
  if (!row) return null;
  const now = new Date();
  const moved = await tx.roomDay.updateMany({
    where: { id: row.id, cleaning_status: RoomCleaningStatus.UNCLEAN, cleaned_by_id: reworkWorkerId },
    data: {
      cleaning_status: RoomCleaningStatus.INSPECTION,
      cleaning_finished_at: now,
      status_changed_by_id: reworkWorkerId,
      status_changed_at: now,
    },
  });
  if (moved.count === 0) return null;
  await tx.roomStatusEvent.create({
    data: { room_day_id: row.id, from_status: RoomCleaningStatus.UNCLEAN, to_status: RoomCleaningStatus.INSPECTION, actor_id: reworkWorkerId, source: RoomStatusSource.APP },
  });
  return row.id;
}

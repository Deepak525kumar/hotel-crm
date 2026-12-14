import { RoomCleaningStatus, RoomStatusSource } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import type { DatabaseTransaction } from '../../lib/db.js';
import { ConflictError, ValidationError } from '../../lib/errors.js';
import { roomKey } from '../rooms/types.js';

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
 *  - A rework that is CANCELLED (3-day expiry, or the rework shift cancelled
 *    by an absence, a manager, Orla, a deactivation) releases the hold:
 *    releaseRoomFromCancelledRework. Without it the room sat UNCLEAN with a
 *    cleaner nobody could displace, so nobody could Start it (review
 *    MEDIUM-1, 2026-12-13).
 *  - assignRework on a board check whose room is back in INSPECTION (the
 *    checker reopens after a completed round) holds the room again:
 *    holdRoomForRework (review LOW-2).
 *
 * HOW A VERIFICATION FINDS ITS ROOM (review MEDIUM-2, 2026-12-13). Not through
 * RoomLog.verification_id. When a manager sends a room for a re-clean and a
 * DIFFERENT cleaner does it, Finish reuses the day's log, which still names
 * the first cleaner. Linking that log to the second cleaner's check put a
 * check of someone else's work on the first cleaner's rooms tab -- the exact
 * mismatch the legacy path refuses. So the log is linked only when its worker
 * is the verification's worker, and the room is found by what the check
 * itself records: hotel + the checked shift's day + room key, which is
 * RoomDay's natural key. One row at most, with or without a log link.
 */

export interface BoardInspectionTarget {
  room_day_id: string;
  hotel_id: string;
  room_number: string;
  room_log_id: string;
  cleaned_by_id: string | null;
  log: { assignment_id: string; worker_id: string; day: Date };
}

/** Step 1 of resolve: only where the row is, so authorization can run before anything about its state is said. */
export async function roomDayLocation(prisma: PrismaClient, roomDayId: string) {
  return prisma.roomDay.findUnique({ where: { id: roomDayId }, select: { hotel_id: true, day: true } });
}

/**
 * Step 2, AFTER the caller has authorized the hotel: the state checks, whose
 * messages name the room. Read-only; every fact is re-checked in the tx.
 */
/**
 * How many days back a room still waiting for inspection is carried onto
 * the checker's board, and may be inspected by a checker on shift TODAY.
 *
 * Owner report 2026-12-15, "deadlock": a cleaner finished a room and went
 * home; no checker inspected it that day; from the next morning the room was
 * stuck in INSPECTION forever. The board only loaded today's rows, so the
 * room never showed, and the checker gate required a shift on the SAME day
 * the room was cleaned, so even by id it was refused ("Checker must have an
 * active assignment at the same hotel on the same day"). Nothing could move
 * it but a manager by hand.
 *
 * Three days, matching the rework expiry window: long enough to cover a
 * weekend with no checker, short enough that a checker is not handed a
 * week-old room nobody can still judge. Older ones a manager settles with a
 * status change.
 */
export const INSPECTION_CARRY_DAYS = 3;

export async function resolveRoomDayForInspection(
  prisma: PrismaClient,
  roomDayId: string
): Promise<BoardInspectionTarget> {
  const row = await prisma.roomDay.findUniqueOrThrow({
    where: { id: roomDayId },
    include: {
      room: { select: { number: true } },
      room_log: { select: { id: true, assignment_id: true, worker_id: true, day: true } },
    },
  });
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
 * INSPECTION -> CLEAN (complete) or UNCLEAN (rework), as a compare-and-swap
 * on everything the check was attributed from: status, cleaner and log as
 * resolved. Two checkers on one room, or a manager re-attributing it between
 * resolve and commit: the swap misses and the throw aborts the whole
 * inspection -- verification, rework assignment and notification included.
 */
export async function markRoomInspected(
  tx: DatabaseTransaction,
  target: { room_day_id: string; cleaned_by_id: string | null; room_log_id: string },
  outcome: 'complete' | 'rework',
  actorId: string
): Promise<void> {
  const now = new Date();
  const to = outcome === 'rework' ? RoomCleaningStatus.UNCLEAN : RoomCleaningStatus.CLEAN;
  const moved = await tx.roomDay.updateMany({
    where: {
      id: target.room_day_id,
      cleaning_status: RoomCleaningStatus.INSPECTION,
      cleaned_by_id: target.cleaned_by_id,
      room_log_id: target.room_log_id,
    },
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
    data: { room_day_id: target.room_day_id, from_status: RoomCleaningStatus.INSPECTION, to_status: to, actor_id: actorId, source: RoomStatusSource.APP },
  });
}

/** The board row a verification is about (see the header), or null. */
async function roomDayOfVerification(tx: DatabaseTransaction, verificationId: string) {
  const v = await tx.qualityVerification.findUnique({
    where: { id: verificationId },
    select: { hotel_id: true, room_number: true, assignment: { select: { day: true } } },
  });
  if (!v || !v.room_number || !v.assignment) return null;
  return tx.roomDay.findFirst({
    where: { hotel_id: v.hotel_id, day: v.assignment.day, room: { room_key: roomKey(v.room_number) } },
    select: { id: true },
  });
}

/** One guarded transition plus its event; false when the swap missed. */
async function swap(
  tx: DatabaseTransaction,
  roomDayId: string,
  where: { from: RoomCleaningStatus; cleanedBy: string | null },
  data: { to: RoomCleaningStatus; cleanedBy?: string | null; finishedAt?: Date | null; actorId: string | null; source: RoomStatusSource }
): Promise<boolean> {
  const now = new Date();
  const moved = await tx.roomDay.updateMany({
    where: { id: roomDayId, cleaning_status: where.from, cleaned_by_id: where.cleanedBy },
    data: {
      cleaning_status: data.to,
      ...(data.cleanedBy !== undefined ? { cleaned_by_id: data.cleanedBy, ...(data.cleanedBy === null ? { cleaning_started_at: null } : {}) } : {}),
      ...(data.finishedAt !== undefined ? { cleaning_finished_at: data.finishedAt } : {}),
      // A system release names no person and leaves the last human decision
      // standing, so an occupancy re-save still cannot overwrite it.
      ...(data.actorId ? { status_changed_by_id: data.actorId, status_changed_at: now } : {}),
    },
  });
  if (moved.count === 0) return false;
  await tx.roomStatusEvent.create({
    data: { room_day_id: roomDayId, from_status: where.from, to_status: data.to, actor_id: data.actorId, source: data.source },
  });
  return true;
}

/**
 * Rework done -> the room is back in the checker's queue. No-op for checks
 * that never came from the board, for a room a manager has since released or
 * re-set, and for a room held by anyone other than the rework worker.
 */
export async function returnRoomFromRework(
  tx: DatabaseTransaction,
  verificationId: string,
  reworkWorkerId: string
): Promise<string | null> {
  const row = await roomDayOfVerification(tx, verificationId);
  if (!row) return null;
  const ok = await swap(tx, row.id, { from: RoomCleaningStatus.UNCLEAN, cleanedBy: reworkWorkerId }, {
    to: RoomCleaningStatus.INSPECTION, finishedAt: new Date(), actorId: reworkWorkerId, source: RoomStatusSource.APP,
  });
  return ok ? row.id : null;
}

/**
 * A rework round on a board room that is back in INSPECTION (assignRework
 * reopening it): UNCLEAN, held for the rework worker, so completing the round
 * returns it to INSPECTION. No-op in any other state.
 */
export async function holdRoomForRework(
  tx: DatabaseTransaction,
  verificationId: string,
  reworkWorkerId: string,
  actorId: string
): Promise<string | null> {
  const row = await roomDayOfVerification(tx, verificationId);
  if (!row) return null;
  const ok = await swap(tx, row.id, { from: RoomCleaningStatus.INSPECTION, cleanedBy: reworkWorkerId }, {
    to: RoomCleaningStatus.UNCLEAN, finishedAt: null, actorId, source: RoomStatusSource.APP,
  });
  return ok ? row.id : null;
}

/**
 * The rework will not be done (expired or its shift cancelled): release the
 * hold so any cleaner can Start the room. Still UNCLEAN -- it was never put
 * right. Only a room still held by THAT round's worker is touched.
 */
export async function releaseRoomFromCancelledRework(
  tx: DatabaseTransaction,
  verificationId: string,
  reworkWorkerId: string
): Promise<string | null> {
  const row = await roomDayOfVerification(tx, verificationId);
  if (!row) return null;
  const ok = await swap(tx, row.id, { from: RoomCleaningStatus.UNCLEAN, cleanedBy: reworkWorkerId }, {
    to: RoomCleaningStatus.UNCLEAN, cleanedBy: null, actorId: null, source: RoomStatusSource.SYSTEM,
  });
  return ok ? row.id : null;
}

/**
 * Roster cutover seam (Epic 5 PR 5.7, ADR-022 §Authorization migration plan /
 * ADR-023 §Compatibility / ADR-024 D1/D2/D5(i)).
 *
 * checkHotelAccess() and 6 consumer modules currently decide worker access by
 * reading `HotelWorker` ACTIVE-membership rows (a per-hotel roster). This
 * module is the single, centralized mapping from a worker's PR 5.6
 * `EmploymentRecord` to the same "is this worker eligible at this hotel?" /
 * "which hotels/workers are eligible?" questions, expressed at group grain
 * per ADR-023's explicit target formula:
 *
 *   worker.hotel_group_id == target_hotel.hotel_group_id
 *
 * REQ-EMP-012 (SPEC-EMP-001, FROZEN): a worker is "assignable only within
 * their Hotel Group" — i.e. per-hotel membership becomes group-grain
 * membership once the cutover flag is on. `EmploymentStatus.ACTIVE` is the
 * parity state for `HotelWorkerStatus.ACTIVE` (SPEC-EMP-001 State and
 * Lifecycle: "Active — may be scheduled and may accept broadcasts").
 *
 * This mirrors the Epic 3 "single injection point" precedent already
 * established by `middleware/permissions.ts`'s `resolveHotelAccess()` /
 * `isHotelInScope()` — every one of the 10 call sites goes through exactly
 * one of the functions below, so the ADR-024 D2 flag flip has one place to
 * change allow/deny/list behavior instead of ten.
 *
 * Mechanism (ADR-024 D2/D3): flag-gated, NOT dual-write, NOT a per-request
 * fallback blend. Deny-by-default mirrors `resolveScope()`'s existing
 * null-scope precedent in `auth/service.ts` — an ungrouped or non-ACTIVE
 * employee has no scope at all, exactly like a user with no JWT scope claim.
 */
import { EmploymentStatus, UserRole } from '@prisma/client';
import { getPrisma } from './db.js';
import { isHotelInScope } from './scope.js';
import type { UserScope } from './jwt.js';
import { todayInCalendarTimezone } from './utils.js';

/**
 * Resolves a worker's group-grain scope from their PR 5.6 EmploymentRecord.
 * Deny-by-default: returns `null` (no scope) when there is no record, the
 * record is not ACTIVE, or `hotel_group_id` is still unset (ADR-023 §4,
 * nullable until hire-approval) — never widens access on missing data.
 */
export async function resolveWorkerGroupScope(userId: string): Promise<UserScope | null> {
  const prisma = getPrisma();
  const record = await prisma.employmentRecord.findUnique({
    where: { user_id: userId },
    select: { status: true, hotel_group_id: true },
  });
  if (!record || record.status !== EmploymentStatus.ACTIVE || !record.hotel_group_id) {
    return null;
  }
  return { type: 'hotel_group', hotel_group_id: record.hotel_group_id };
}

/**
 * Forward case (#1-4, #6): is this worker eligible to act at this hotel?
 * Reuses the existing `isHotelInScope()` hotel->group resolution rather than
 * reimplementing it.
 *
 * Also enforces the hotel blocklist (REQ-EMP-005 / RULE-EMP-07,
 * 2026-08-06 wiring): `EmployeeBlocklistEntry` previously existed as
 * pure audit-log data — created and readable, but checked by nothing. A
 * blocked worker could still be broadcast-accepted, reassigned, or
 * scheduled at the exact hotel they were blocked from. This is the single
 * choke point every caller already goes through (see the module doc
 * comment above), so the check lands here once rather than at each of the
 * 5 call sites individually.
 */
export async function isWorkerEligibleForHotel(userId: string, hotelId: string): Promise<boolean> {
  const scope = await resolveWorkerGroupScope(userId);
  if (!(await isHotelInScope(scope, hotelId))) return false;

  const prisma = getPrisma();
  const record = await prisma.employmentRecord.findUnique({
    where: { user_id: userId },
    select: { id: true },
  });
  if (!record) return false; // unreachable in practice (resolveWorkerGroupScope already required one), but keeps this function total rather than assuming its caller's shape.

  const blocked = await prisma.employeeBlocklistEntry.findUnique({
    where: { hotel_id_employment_record_id: { hotel_id: hotelId, employment_record_id: record.id } },
    select: { id: true },
  });
  return !blocked;
}

/**
 * Reverse case (#5): given a worker, which hotels are they eligible at?
 * Only ever needs to handle the `hotel_group` shape `resolveWorkerGroupScope`
 * returns (or `null`) — `global`/`hotel` scopes are not reachable here.
 */
export async function listEligibleHotelIds(userId: string): Promise<string[]> {
  const scope = await resolveWorkerGroupScope(userId);
  if (!scope || scope.type !== 'hotel_group') return [];
  const prisma = getPrisma();
  const hotels = await prisma.hotel.findMany({
    where: { hotel_group_id: scope.hotel_group_id },
    select: { id: true },
  });
  return hotels.map((h) => h.id);
}

/**
 * Reverse case (#7): given a hotel, which workers are eligible there (fan-out
 * roster)? Resolves the hotel's group first; an ungrouped hotel has no
 * eligible workers under the cutover.
 *
 * `role` (2026-08-27, job-requests target_role): narrows the roster to one
 * account role — a JobRequest's `target_role` means "workers" here can mean
 * WORKER or CHECKER, and the two must never be mixed into the same
 * eligible/notified set. `EmploymentRecord` carries no role of its own (a
 * checker has one exactly like a worker does), so this joins through to the
 * linked `User` row. Omitted entirely by every pre-existing caller, so this
 * is additive — the unfiltered (both-roles) shape stays available for any
 * future caller that genuinely wants it.
 */
export async function listEligibleWorkerIds(
  hotelId: string,
  role?: UserRole | UserRole[]
): Promise<string[]> {
  const prisma = getPrisma();
  const hotel = await prisma.hotel.findUnique({
    where: { id: hotelId },
    select: { hotel_group_id: true },
  });
  if (!hotel?.hotel_group_id) return [];
  const records = await prisma.employmentRecord.findMany({
    where: {
      hotel_group_id: hotel.hotel_group_id,
      status: EmploymentStatus.ACTIVE,
      // An ARRAY narrows to several roles at once (2026-09-10). The chatbot's
      // name resolver needs WORKER and CHECKER together and neither alone:
      // a checker works a shift exactly as a worker does, but passing no role
      // would also sweep in managers and admins who hold employment records.
      ...(role ? { user: { role: Array.isArray(role) ? { in: role } : role } } : {}),
    },
    select: { user_id: true },
  });
  return records.map((r) => r.user_id);
}

/**
 * Which hotels a CHECKER may see (D5/D22, owner decision 2026-12-20).
 *
 * Until 2026-12-20 a checker had no hotel limit at all: resolveHotelAccess()
 * waves checkers through (PATCH-04 §4c, quality staff work across hotels) and
 * listHotels() deliberately left them unscoped. The full-traversal audit
 * showed what that meant on production: a checker employed in one group read
 * another group's hotel directory, its blocklist and its leaderboard (every
 * worker's name and average score). The owner chose "employment group plus
 * the hotels they are rostered at that day": a checker borrowed by another
 * group for a shift can still do that shift, and sees nothing else there.
 *
 * Deliberately NOT applied inside resolveHotelAccess(): that bypass also
 * carries inspection writes, where a checker finishing yesterday's late
 * inspection must not be locked out at midnight. The read leaks are closed at
 * their own routes/services instead, which is where the audit found them.
 *
 * "Rostered today" = a live (not CANCELLED/REASSIGNED) assignment whose
 * WorkerAssignment.day is today in Europe/Berlin. `day` is written by every
 * creation path (PR 9.6), so it covers calendar-placed and broadcast shifts
 * alike. A DATE column is keyed at midnight UTC; today's key is built the
 * same way.
 */
export async function listCheckerVisibleHotelIds(userId: string): Promise<string[]> {
  const prisma = getPrisma();
  const today = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
  const [groupHotelIds, rostered] = await Promise.all([
    listEligibleHotelIds(userId),
    prisma.workerAssignment.findMany({
      where: {
        worker_id: userId,
        status: { notIn: ['CANCELLED', 'REASSIGNED'] },
        day: today,
      },
      select: { hotel_id: true },
    }),
  ]);
  return [...new Set([...groupHotelIds, ...rostered.map((a) => a.hotel_id)])];
}

export async function isHotelVisibleToChecker(userId: string, hotelId: string): Promise<boolean> {
  return (await listCheckerVisibleHotelIds(userId)).includes(hotelId);
}

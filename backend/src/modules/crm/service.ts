import { BaseService } from '../../lib/base-service.js';
import { ConflictError, NotFoundError, ValidationError, ForbiddenError } from '../../lib/errors.js';
import {
  CreateHotelRequest, UpdateHotelRequest,
  ListHotelsQuery,
  CreateHotelGroupRequest, UpdateHotelGroupRequest,
  ListHotelGroupsQuery,
} from './types.js';
import { resolveNonAdminScopeFilter, isScopedManagerRole } from '../../lib/scope.js';
import { isHotelVisibleToChecker, listCheckerVisibleHotelIds, listEligibleHotelIds } from '../../lib/roster-scope.js';
import { ACTIVE_ASSIGNMENT_STATUSES, assignmentService } from '../assignments/service.js';
import { jobRequestService } from '../job-requests/service.js';
import { notificationService } from '../notifications/service.js';
// ADR-031 D-4: a state change that alters authorization must invalidate
// already-issued access tokens atomically with the change itself. Archiving
// releases the manager/RM posting, which is exactly such a change -- see the
// bumps in the two archive paths below.
import { bumpTokenGeneration } from '../auth/service.js';
import type { UserScope } from '../../lib/jwt.js';
import { OutboxTransport } from '@prisma/client';

/**
 * billing_info is the customer group's invoicing details. Owner decision D8
 * (2026-12-20): only an admin and the group's regional manager may read it.
 * Before that, any hotel manager in the group got it on every hotel-groups
 * read (full-traversal audit, seen live on production). The RM half is
 * already "the group's" RM because both reads are scope-filtered to the
 * caller's own group before this runs.
 */
export function withBillingVisibility<T extends { billing_info?: string | null }>(
  group: T,
  role: string,
): T | Omit<T, 'billing_info'> {
  if (role === 'admin' || role === 'regional_manager') return group;
  const rest = { ...group };
  delete rest.billing_info;
  return rest;
}

export class CrmService extends BaseService {
  // ── Hotels ─────────────────────────────────────────────────────────────────

  async listHotels(
    query: ListHotelsQuery,
    actorRole: string,
    actorId?: string,
    actorScope?: UserScope | null
  ) {
    const { page, limit, search, is_active, country, hotel_group_id, include_deleted, only_deleted } = query;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    // Deleted entities are invisible to normal operational reads (2026-08-07).
    // Before this, deleted_at was written by deleteHotel() and read by NOTHING
    // in CRM, so a "deleted" hotel still appeared in every list and picker
    // while job-requests and manager assignment silently rejected it.
    //
    // Admin-only opt-in, for the archived/restore view. A non-admin cannot
    // widen their own visibility by passing the flag.
    const includeDeleted = include_deleted === 'true' && actorRole === 'admin';
    const onlyDeleted = only_deleted === 'true' && actorRole === 'admin';
    
    if (onlyDeleted) {
      where['deleted_at'] = { not: null };
    } else if (!includeDeleted) {
      where['deleted_at'] = null;
    }
    if (is_active !== undefined) where['is_active'] = is_active === 'true';
    if (country) where['country'] = { equals: country, mode: 'insensitive' };
    if (hotel_group_id) where['hotel_group_id'] = hotel_group_id;
    if (search) {
      where['OR'] = [
        { name: { contains: search, mode: 'insensitive' } },
        { city: { contains: search, mode: 'insensitive' } },
      ];
    }

    // Non-admins/managers see only active hotels. `regional_manager` counts as
    // a manager here (ADR-030 §3 C-05, D-5): an RM administers its group's
    // hotels and must see an inactive one for the same reason a Hotel Manager
    // must — it was omitted from this allowlist while `manager` was present.
    if (actorRole !== 'admin' && !isScopedManagerRole(actorRole)) {
      where['is_active'] = true;
    }

    // `worker` is roster-scoped to their eligible hotels (ADR-022/024, the
    // same group-grain model `resolveHotelAccess()`'s worker-roster branch
    // uses for the DETAIL route) — without this, widening the route's role
    // gate to admit `worker` (product decision, 2026-08-05, C-05) would leak
    // every active hotel on the platform to every worker, a strictly worse
    // outcome than the 403 it replaces.
    //
    // `checker` was unscoped here "by design" until 2026-12-20, matching its
    // cross-hotel bypass on the detail route. The full-traversal audit showed
    // what that cost on production: a checker employed in one group listed
    // every hotel of every other customer group. Owner decision D22: a checker
    // sees their employment group plus the hotels they are rostered at today.
    if (actorRole === 'worker') {
      const eligibleHotelIds = actorId ? await listEligibleHotelIds(actorId) : [];
      where['id'] = { in: eligibleHotelIds };
    } else if (actorRole === 'checker') {
      const visibleHotelIds = actorId ? await listCheckerVisibleHotelIds(actorId) : [];
      where['id'] = { in: visibleHotelIds };
    } else if (isScopedManagerRole(actorRole)) {
      // IDOR fix (2026-08-08): a manager/regional_manager previously got NO
      // scope filtering here at all -- the is_active override above narrows
      // only the active-flag default, not which hotels are visible. The
      // DETAIL route (GET /hotels/:id) already scopes via checkHotelAccess();
      // this LIST route had nothing equivalent, leaking every hotel
      // platform-wide to any manager. Finer-grained than
      // resolveNonAdminScopeFilter() (which always collapses to group,
      // correct for listHotelGroups() but too coarse here): a hotel-scoped
      // manager sees only their one hotel, matching isHotelInScope's own
      // per-type behavior elsewhere (attendance/job-requests list()).
      const scope = actorScope ?? null;
      if (!scope) {
        where['id'] = '__none__';
      } else if (scope.type === 'hotel') {
        // Intersect with any caller-supplied id/group filter rather than
        // overwrite it -- a manager asking for a hotel or group outside
        // their own scope gets zero rows, not a silently substituted result.
        where['id'] = where['id'] && where['id'] !== scope.hotel_id ? '__none__' : scope.hotel_id;
      } else if (scope.type === 'hotel_group') {
        where['hotel_group_id'] =
          where['hotel_group_id'] && where['hotel_group_id'] !== scope.hotel_group_id
            ? '__none__'
            : scope.hotel_group_id;
      }
      // scope.type === 'global' -> no added restriction.
    }

    const [hotels, total] = await Promise.all([
      this.prisma.hotel.findMany({
        where,
        skip,
        take: limit,
        orderBy: { name: 'asc' },
        select: {
          id: true, name: true, city: true, country: true,
          address: true, timezone: true, is_active: true,
          accepting_jobs: true, hotel_group_id: true, manager_user_id: true,
          created_at: true, updated_at: true,
        },
      }),
      this.prisma.hotel.count({ where }),
    ]);

    return {
      hotels,
      pagination: {
        page, per_page: limit, total,
        total_pages: Math.ceil(total / limit),
        has_next: page * limit < total,
        has_prev: page > 1,
      },
    };
  }

  async getHotel(
    hotelId: string,
    actorId: string,
    actorRole: string,
    ip?: string,
    includeDeleted = false
  ) {
    const hotel = await this.prisma.hotel.findUnique({
      where: { id: hotelId },
      include: {
        hotel_group: {
          select: {
            name: true,
            regional_manager: { select: { first_name: true, last_name: true } },
          },
        },
        manager: { select: { first_name: true, last_name: true } },
      },
    });
    if (!hotel) throw new NotFoundError('Hotel not found');
    // A deleted hotel reads as absent to everyone except an admin explicitly
    // looking at the archive -- 404 rather than 403, so its existence is not
    // disclosed to callers who should not see it.
    if (hotel.deleted_at && !(includeDeleted && actorRole === 'admin')) {
      throw new NotFoundError('Hotel not found');
    }
    // The detail half of the checker directory scope (D22, 2026-12-20; see
    // listHotels). checkHotelAccess() on this route waves checkers through.
    if (actorRole === 'checker' && !(await isHotelVisibleToChecker(actorId, hotelId))) {
      throw new ForbiddenError(`Cannot access hotel ${hotelId}`);
    }

    await this.logAudit(actorId, actorRole, 'VIEW', 'HOTEL', hotelId, {}, ip);
    
    // Flatten related names for the frontend so it doesn't need to fetch
    // restricted endpoints to render display names.
    return {
      ...hotel,
      hotel_group_name: hotel.hotel_group?.name ?? null,
      regional_manager_name: hotel.hotel_group?.regional_manager
        ? `${hotel.hotel_group.regional_manager.first_name} ${hotel.hotel_group.regional_manager.last_name}`
        : null,
      manager_name: hotel.manager
        ? `${hotel.manager.first_name} ${hotel.manager.last_name}`
        : null,
    };
  }

  async createHotel(data: CreateHotelRequest, actorId: string, actorRole: string, ip?: string) {
    const hotel = await this.prisma.hotel.create({
      data: {
        name: data.name,
        city: data.city,
        country: data.country,
        address: data.address,
        timezone: data.timezone,
        latitude: data.latitude,
        longitude: data.longitude,
      },
    });

    await this.logAudit(actorId, actorRole, 'MODIFY', 'HOTEL', hotel.id, { action: 'create', name: hotel.name }, ip);
    return hotel;
  }

  // Person-centric assignment redesign (2026-08-07): this method no longer
  // touches Hotel.manager_user_id (or its assigned_at/vacated_at/
  // vacancy_reason companions) at all -- that write path moved exclusively
  // to users/service.ts#updateUserRole (PUT /users/:id/role). Previously
  // this method AND updateUserRole could both write manager_user_id, and
  // only updateUserRole had correct vacate-on-demotion logic -- the split
  // write path was the source data-integrity bug this redesign fixes. The
  // lock-ordering concerns documented on the old version of this method
  // (User-then-Hotel, re-read-under-lock) no longer apply here since this
  // method no longer locks or writes any User row.
  async updateHotel(hotelId: string, data: UpdateHotelRequest, actorId: string, actorRole: string, ip?: string) {
    const hotel = await this.prisma.hotel.findUnique({ where: { id: hotelId } });
    if (!hotel) throw new NotFoundError('Hotel not found');

    if (data.hotel_group_id !== undefined && data.hotel_group_id !== null) {
      await this.assertHotelGroupExists(data.hotel_group_id);
    }

    const nextGroupId = data.hotel_group_id === undefined ? hotel.hotel_group_id : data.hotel_group_id;
    const groupChanged = nextGroupId !== hotel.hotel_group_id;

    // Staff move with their hotel (ADR-023 amendment, 2026-12-09). Employment
    // is group-grain, so before this a hotel moved to another group took
    // nobody with it: its staff stayed on the old group, and every
    // group-scoped read (listEligibleWorkerIds, roster scope, the chatbot's
    // name resolution) stopped finding them at their own hotel.
    //
    // Reported live 2026-12-08: an admin moved a hotel into a new
    // group and archived the old one two minutes later. All ten staff were
    // left on the archived group; for the rest of the evening the assistant
    // answered "not found" for every person the admin tried to place there.
    // Repaired by hand through employeeManagementService.assign().
    //
    // Only records whose PRIMARY hotel is this one follow it. A person based
    // at another hotel of the old group stays put -- they still work there.
    // Every status moves, not just ACTIVE, so a later rehire or approval lands
    // in the right group instead of re-creating the same split.
    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.hotel.update({
      where: { id: hotelId },
      data: {
        name: data.name ?? hotel.name,
        city: data.city ?? hotel.city,
        country: data.country ?? hotel.country,
        address: data.address ?? hotel.address,
        timezone: data.timezone ?? hotel.timezone,
        is_active: data.is_active ?? hotel.is_active,
        accepting_jobs: data.accepting_jobs ?? hotel.accepting_jobs,
        // `undefined` (field omitted) leaves the existing value; `null`
        // (field explicitly sent) clears the assignment.
        hotel_group_id: data.hotel_group_id === undefined ? hotel.hotel_group_id : data.hotel_group_id,
        // Same undefined-vs-null rule as hotel_group_id above. "Bug 15" made
        // these nullable in the schema so a geofence could be removed, but
        // `??` here turned the null back into the old value: the PATCH
        // answered 200 and the hotel kept its coordinates (2026-12-16, the
        // App Review demo hotel could not be un-geofenced, so every check-in
        // from Cupertino would have been refused).
        latitude: data.latitude === undefined ? hotel.latitude : data.latitude,
        longitude: data.longitude === undefined ? hotel.longitude : data.longitude,
      },
    });

      // Not when the hotel leaves every group (null): a group-less employment
      // record has no scope at all, which is worse than the old group.
      let movedStaff = 0;
      if (groupChanged && nextGroupId) {
        const moved = await tx.employmentRecord.updateMany({
          where: {
            primary_hotel_id: hotelId,
            hotel_group_id: hotel.hotel_group_id,
          },
          data: { hotel_group_id: nextGroupId, version: { increment: 1 } },
        });
        movedStaff = moved.count;
        // Applications still in review carry the hotel and group they are
        // heading for as live defaults (target_*, ADR-065 §6 item 7). A stale
        // target group would assign the applicant straight back into the old
        // group on approval -- the same split as above, one step later.
        await tx.employmentRecord.updateMany({
          where: { target_primary_hotel_id: hotelId, target_hotel_group_id: hotel.hotel_group_id },
          data: { target_hotel_group_id: nextGroupId },
        });
      }

      await this.logAudit(
        actorId,
        actorRole,
        'MODIFY',
        'HOTEL',
        hotelId,
        groupChanged
          ? { fields: Object.keys(data), from_hotel_group_id: hotel.hotel_group_id, to_hotel_group_id: nextGroupId, moved_staff: movedStaff }
          : { fields: Object.keys(data) },
        ip,
        undefined,
        undefined,
        tx
      );
      return updated;
    });

    return result;
  }

  // Epic 5 PR 5.3 (ADR-023): validates a hotel-group assignment references an
  // existing group before writing, mirroring assertRegionalManagerExists
  // below. HotelGroup has no soft-delete field (ADR-023's decided shape), so
  // existence is the only check needed.
  private async assertHotelGroupExists(hotelGroupId: string): Promise<void> {
    const hotelGroup = await this.prisma.hotelGroup.findUnique({ where: { id: hotelGroupId } });
    // An archived group is not a valid target (2026-12-09). The comment above
    // predates soft-delete on HotelGroup; without this a hotel -- and now its
    // staff -- could be moved into a group that is out of operation.
    if (!hotelGroup || hotelGroup.deleted_at) {
      throw new ValidationError('hotel_group_id does not reference an existing hotel group', [
        { field: 'hotel_group_id', message: 'Hotel group not found' },
      ]);
    }
  }

  // Person-centric assignment redesign (2026-08-07): the manager-role check
  // formerly here (assertHotelManagerExists) moved into
  // users/service.ts#updateUserRole, the sole write path for
  // Hotel.manager_user_id now.

  /**
   * ACTIVE -> DEACTIVATED. Temporary and reversible: the hotel still exists
   * and we intend to use it again. It keeps appearing in admin views and
   * reports; only operational availability stops.
   */
  async deactivateHotel(hotelId: string, actorId: string, actorRole: string, ip?: string) {
    const hotel = await this.prisma.hotel.findUnique({ where: { id: hotelId } });
    if (!hotel) throw new NotFoundError('Hotel not found');
    if (hotel.deleted_at) throw new ConflictError('Restore this hotel before deactivating it');
    if (!hotel.is_active) throw new ConflictError('Hotel is already deactivated');

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.hotel.update({
        where: { id: hotelId },
        data: { is_active: false },
      });
      await this.logAudit(actorId, actorRole, 'MODIFY', 'HOTEL', hotelId, { action: 'deactivate', name: hotel.name }, ip, undefined, undefined, tx);
      
      // Notify associated users (manager, regional manager, active workers)
      const fullHotel = await tx.hotel.findUnique({ where: { id: hotelId }, include: { hotel_group: true } });
      const hotelWorkers = await tx.hotelWorker.findMany({ where: { hotel_id: hotelId, status: 'ACTIVE' } });
      
      const recipients = new Set<string>();
      if (fullHotel?.manager_user_id) recipients.add(fullHotel.manager_user_id);
      if (fullHotel?.hotel_group?.regional_manager_user_id) recipients.add(fullHotel.hotel_group.regional_manager_user_id);
      (hotelWorkers || []).forEach(w => recipients.add(w.worker_id));

      for (const recipientId of recipients) {
        await notificationService.enqueue(
          {
            recipientId,
            type: 'HOTEL_DEACTIVATED',
            title: 'Hotel Deactivated',
            message: `${hotel.name} has been deactivated.`,
            hotelId,
            sourceModule: 'CRM',
            producerService: 'CrmService',
            transports: [OutboxTransport.EMAIL, OutboxTransport.PUSH],
          },
          tx
        );
      }
      
      return updated;
    });
    await this.cascadeCancelHotelWork(hotelId, actorId, actorRole);
    return result;
  }

  /** DEACTIVATED -> ACTIVE. The inverse of deactivateHotel(). */
  async reactivateHotel(hotelId: string, actorId: string, actorRole: string, ip?: string) {
    const hotel = await this.prisma.hotel.findUnique({ where: { id: hotelId } });
    if (!hotel) throw new NotFoundError('Hotel not found');
    if (hotel.deleted_at) throw new ConflictError('Restore this hotel before reactivating it');
    if (hotel.is_active) throw new ConflictError('Hotel is already active');

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.hotel.update({
        where: { id: hotelId },
        data: { is_active: true },
      });
      await this.logAudit(actorId, actorRole, 'MODIFY', 'HOTEL', hotelId, { action: 'reactivate', name: hotel.name }, ip, undefined, undefined, tx);
      
      // Notify associated users (manager, regional manager, active workers)
      const fullHotel = await tx.hotel.findUnique({ where: { id: hotelId }, include: { hotel_group: true } });
      const hotelWorkers = await tx.hotelWorker.findMany({ where: { hotel_id: hotelId, status: 'ACTIVE' } });
      
      const recipients = new Set<string>();
      if (fullHotel?.manager_user_id) recipients.add(fullHotel.manager_user_id);
      if (fullHotel?.hotel_group?.regional_manager_user_id) recipients.add(fullHotel.hotel_group.regional_manager_user_id);
      (hotelWorkers || []).forEach(w => recipients.add(w.worker_id));

      for (const recipientId of recipients) {
        await notificationService.enqueue(
          {
            recipientId,
            type: 'HOTEL_ACTIVATED',
            title: 'Hotel Reactivated',
            message: `${hotel.name} has been reactivated.`,
            hotelId,
            sourceModule: 'CRM',
            producerService: 'CrmService',
            transports: [OutboxTransport.EMAIL, OutboxTransport.PUSH],
          },
          tx
        );
      }
      
      return updated;
    });
    return result;
  }

  /**
   * -> DELETED. Permanent removal from operations, history preserved.
   *
   * Distinct from DEACTIVATED in kind, not just degree: a deleted hotel
   * disappears from every operational list, picker and assignment flow (see
   * the deleted_at filters in listHotels/getHotel), and returns only through
   * an explicit admin restore. Deactivation is a Tuesday-to-Thursday pause;
   * deletion means we are done with this hotel.
   *
   * Sets is_active=false alongside deleted_at so the two columns can never
   * disagree -- a deleted-but-active row is not a state this model has.
   *
   * Never removes the row. True row removal, if it is ever needed, belongs in
   * a separate PURGE operation with stronger authentication rather than being
   * overloaded onto this one.
   */
  async deleteHotel(hotelId: string, actorId: string, actorRole: string, ip?: string) {
    const hotel = await this.prisma.hotel.findUnique({ where: { id: hotelId } });
    if (!hotel) throw new NotFoundError('Hotel not found');
    if (hotel.deleted_at) throw new ConflictError('Hotel is already deleted');

    const result = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const updated = await tx.hotel.update({
        where: { id: hotelId },
        data: {
          is_active: false,
          deleted_at: now,
          // Release the posting along with the hotel. manager_user_id is
          // unique, so an archived hotel that keeps holding its Manager makes
          // that person unpostable anywhere else until someone restores or
          // hand-edits the row -- and their own profile reads as unassigned
          // meanwhile, because the assignment they still hold is on a hotel
          // no list shows. Reported live for the group equivalent below.
          //
          // Not restored by restoreHotel() on purpose: whoever ran the hotel
          // months ago may be gone or posted elsewhere, so re-attaching them
          // silently would be a worse guess than leaving the slot open.
          manager_user_id: null,
          manager_assigned_at: null,
          manager_vacated_at: now,
          manager_vacancy_reason: 'TERMINATED',
        },
      });
      if (hotel.manager_user_id) {
        await tx.hotelManagerAssignmentHistory.updateMany({
          where: { hotel_id: hotelId, manager_user_id: hotel.manager_user_id, unassigned_at: null },
          data: { unassigned_at: now, unassigned_by_id: actorId, reason: 'TERMINATED' },
        });
        // Their scope came FROM this pointer (auth/service.ts resolveScope
        // reads Hotel.manager_user_id), so nulling it changes what they are
        // authorized to do -- while their already-issued access token still
        // carries the old `scope` claim, which authMiddleware takes from the
        // JWT rather than re-deriving. Without this the manager keeps acting
        // on the archived hotel until that token expires. ADR-031 D-4 is the
        // convention every other authorization change here follows.
        await bumpTokenGeneration(tx, hotel.manager_user_id);
      }
      await this.logAudit(actorId, actorRole, 'DELETE', 'HOTEL', hotelId, { name: hotel.name }, ip, undefined, undefined, tx);
      return updated;
    });
    await this.cascadeCancelHotelWork(hotelId, actorId, actorRole);
    return result;
  }

  /**
   * Cascade fix (2026-08-08): deactivate/delete previously only ever touched
   * the Hotel row itself -- every JobRequest and WorkerAssignment at that
   * hotel stayed OPEN/CONFIRMED/IN_PROGRESS indefinitely, so a worker could
   * still travel to and attempt to check into a shift at a hotel that had
   * just been paused or permanently closed.
   *
   * Runs AFTER the parent's own update commits, same "delegates to the
   * owning service's own transaction, not composed into this one" boundary
   * job-requests/service.ts#cascadeCancelAssignments already established for
   * the identical class of problem (a crash between the two leaves the
   * hotel deactivated/deleted but some work still active -- the same
   * accepted tradeoff that precedent already carries).
   *
   * Two independent passes, not one: cancelling every cancellable JobRequest
   * (DRAFT/OPEN/PARTIALLY_FILLED, via ALLOWED_TRANSITIONS) already
   * cascade-cancels ITS OWN linked assignments (job-requests/service.ts), but
   * a FILLED JobRequest is not itself cancellable and a calendar-placed
   * WorkerAssignment has no JobRequest at all -- so any active assignment at
   * the hotel still needs its own direct pass to be caught in both cases.
   */
  private async cascadeCancelHotelWork(hotelId: string, actorId: string, actorRole: string): Promise<void> {
    const actor = { userId: actorId, role: actorRole, scope: null };

    const jobRequests = await this.prisma.jobRequest.findMany({
      where: { hotel_id: hotelId, status: { in: ['DRAFT', 'OPEN', 'PARTIALLY_FILLED'] } },
      select: { id: true },
    });
    for (const jr of jobRequests) {
      await jobRequestService.update(
        jr.id,
        { status: 'CANCELLED', cancellation_reason: 'The hotel was deactivated or deleted' },
        actor
      );
    }

    const assignments = await this.prisma.workerAssignment.findMany({
      where: { hotel_id: hotelId, status: { in: ACTIVE_ASSIGNMENT_STATUSES } },
      select: { id: true },
    });
    for (const a of assignments) {
      await assignmentService.update(
        a.id,
        { status: 'CANCELLED', cancellation_reason: 'The hotel was deactivated or deleted' },
        actorId,
        actorRole,
        null
      );
    }
  }

  /**
   * DELETED -> ACTIVE. Admin restore from the archived view.
   *
   * Clears both columns together. Clearing only deleted_at would leave the
   * hotel restored-but-deactivated, and clearing only is_active was the
   * original bug: the edit form could flip is_active while deleted_at stayed
   * set, producing a hotel visible in CRM lists but rejected by work requests
   * and manager assignment.
   */
  async restoreHotel(hotelId: string, actorId: string, actorRole: string, ip?: string) {
    const hotel = await this.prisma.hotel.findUnique({ where: { id: hotelId } });
    if (!hotel) throw new NotFoundError('Hotel not found');
    if (!hotel.deleted_at) throw new ConflictError('Hotel is not deleted');

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.hotel.update({
        where: { id: hotelId },
        data: { is_active: true, deleted_at: null },
      });
      await this.logAudit(actorId, actorRole, 'MODIFY', 'HOTEL', hotelId, { action: 'restore', name: hotel.name }, ip, undefined, undefined, tx);
      return updated;
    });
    return result;
  }

  // ── Hotel Groups (Epic 5 PR 5.2, ADR-023) ───────────────────────────────────
  // Additive alongside Hotel CRUD above. Nothing in the request pipeline reads
  // hotel_group_id/manager_user_id for authorization scoping yet — that lands
  // at PR 5.4 (scope-claim issuance) / PR 5.5 (authz flip), per ADR-024.

  // Person-centric assignment redesign (2026-08-07): the RM-role check
  // formerly here (assertRegionalManagerExists) moved into
  // users/service.ts#updateUserRole, the sole write path for
  // HotelGroup.regional_manager_user_id now.

  // ADR-030 PR-4 (D-7, C-08): previously unscoped — any manager listed every
  // hotel group regardless of their own. Filters, does not deny (D-7): a
  // scoped manager/regional_manager just sees their own group's row.
  // Default-deny shape (security review FIND-01): admin is the only
  // explicit bypass, not a `{manager, regional_manager}` allowlist — any
  // other role reaching this method is scope-resolved, not implicitly
  // trusted. See the matching note in users/service.ts listUsers.
  async listHotelGroups(query: ListHotelGroupsQuery, actor: { role: string; scope: UserScope | null }) {
    const { page, limit, include_deleted, only_deleted } = query;
    const skip = (page - 1) * limit;

    const where: Record<string, unknown> = {};
    // See listHotels(): deleted groups are invisible to operational reads,
    // with an admin-only opt-in for the archived view.
    const includeDeleted = include_deleted === 'true' && actor.role === 'admin';
    const onlyDeleted = only_deleted === 'true' && actor.role === 'admin';

    if (onlyDeleted) {
      where['deleted_at'] = { not: null };
    } else if (!includeDeleted) {
      where['deleted_at'] = null;
    }
    if (actor.role !== 'admin') {
      const scopeFilter = await resolveNonAdminScopeFilter(actor.role, actor.scope);
      if (scopeFilter.kind === 'deny') {
        where['id'] = '__none__';
      } else if (scopeFilter.kind === 'group') {
        where['id'] = scopeFilter.hotelGroupId;
      }
    }

    const [rows, total] = await Promise.all([
      this.prisma.hotelGroup.findMany({
        where,
        skip,
        take: limit,
        orderBy: { name: 'asc' },
        include: { regional_manager: { select: { first_name: true, last_name: true } } },
      }),
      this.prisma.hotelGroup.count({ where }),
    ]);

    // The RM's NAME, flattened as getHotel() does. Found 2026-12-18 on a
    // simulator walk-through: a hotel manager's Hotel groups screen printed the
    // RM's raw user id ("cmxq24wiu01...") under the group name, because the
    // client resolved it from a user list a hotel manager may not read and
    // fell back to the id. Additive: regional_manager_user_id is unchanged.
    const hotelGroups = rows.map(({ regional_manager, ...g }) => ({
      ...withBillingVisibility(g, actor.role),
      regional_manager_name: regional_manager
        ? `${regional_manager.first_name} ${regional_manager.last_name}`.trim()
        : null,
    }));

    return {
      hotelGroups,
      pagination: {
        page, per_page: limit, total,
        total_pages: Math.ceil(total / limit),
        has_next: page * limit < total,
        has_prev: page > 1,
      },
    };
  }

  // ADR-030 PR-4 (D-7, C-08): single-resource fetch, so "filter" isn't
  // expressible — an out-of-scope group now denies (403), matching the
  // existing checkHotelAccess() convention for single-hotel fetches.
  // Default-deny shape (security review FIND-01): see listHotelGroups above.
  async getHotelGroup(
    hotelGroupId: string,
    actorId: string,
    actorRole: string,
    actorScope: UserScope | null,
    ip?: string,
    includeDeleted = false
  ) {
    const hotelGroup = await this.prisma.hotelGroup.findUnique({ where: { id: hotelGroupId } });
    if (!hotelGroup) throw new NotFoundError('Hotel group not found');
    // See getHotel(): a deleted group reads as absent, 404 not 403.
    if (hotelGroup.deleted_at && !(includeDeleted && actorRole === 'admin')) {
      throw new NotFoundError('Hotel group not found');
    }

    if (actorRole !== 'admin') {
      const scopeFilter = await resolveNonAdminScopeFilter(actorRole, actorScope);
      const inScope = scopeFilter.kind === 'group' && scopeFilter.hotelGroupId === hotelGroupId;
      if (!inScope) throw new ForbiddenError('Hotel group not in your scope');
    }

    await this.logAudit(actorId, actorRole, 'VIEW', 'HOTEL_GROUP', hotelGroupId, {}, ip);
    return withBillingVisibility(hotelGroup, actorRole);
  }

  // Person-centric assignment redesign (2026-08-07): no longer accepts or
  // writes regional_manager_user_id at all — a HotelGroup is created RM-less
  // (a legitimate transitional state, mirroring Hotel's existing
  // no-manager-yet vacancy model) and the RM is assigned afterward via
  // users/service.ts#updateUserRole.
  async createHotelGroup(data: CreateHotelGroupRequest, actorId: string, actorRole: string, ip?: string) {
    const hotelGroup = await this.prisma.$transaction(async (tx) => {
      const created = await tx.hotelGroup.create({
        data: {
          name: data.name,
          billing_info: data.billing_info,
        },
      });

      await this.logAudit(actorId, actorRole, 'MODIFY', 'HOTEL_GROUP', created.id, { action: 'create', name: created.name }, ip, undefined, undefined, tx);
      return created;
    });

    return hotelGroup;
  }

  // Person-centric assignment redesign (2026-08-07): no longer touches
  // HotelGroup.regional_manager_user_id (or its assigned_at/vacated_at/
  // vacancy_reason companions) at all -- that write path moved exclusively
  // to users/service.ts#updateUserRole. The lock-ordering / RM-transfer
  // concerns documented on the old version of this method no longer apply
  // since this method no longer locks or writes any User row.
  async updateHotelGroup(hotelGroupId: string, data: UpdateHotelGroupRequest, actorId: string, actorRole: string, ip?: string) {
    const existing = await this.prisma.hotelGroup.findUnique({ where: { id: hotelGroupId } });
    if (!existing) throw new NotFoundError('Hotel group not found');

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.hotelGroup.update({
        where: { id: hotelGroupId },
        data: {
          name: data.name ?? existing.name,
          billing_info: data.billing_info ?? existing.billing_info,
        },
      });

      await this.logAudit(actorId, actorRole, 'MODIFY', 'HOTEL_GROUP', hotelGroupId, { fields: Object.keys(data) }, ip, undefined, undefined, tx);
      return updated;
    });

    return result;
  }

  /** ACTIVE -> DEACTIVATED for a group. Mirrors deactivateHotel(). */
  async deactivateHotelGroup(hotelGroupId: string, actorId: string, actorRole: string, ip?: string) {
    const group = await this.prisma.hotelGroup.findUnique({ where: { id: hotelGroupId } });
    if (!group) throw new NotFoundError('Hotel group not found');
    if (group.deleted_at) throw new ConflictError('Restore this hotel group before deactivating it');
    if (!group.is_active) throw new ConflictError('Hotel group is already deactivated');

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.hotelGroup.update({
        where: { id: hotelGroupId },
        data: { is_active: false },
      });
      await this.logAudit(actorId, actorRole, 'MODIFY', 'HOTEL_GROUP', hotelGroupId, { action: 'deactivate', name: group.name }, ip, undefined, undefined, tx);
      return updated;
    });
    return result;
  }

  /** DEACTIVATED -> ACTIVE for a group. */
  async reactivateHotelGroup(hotelGroupId: string, actorId: string, actorRole: string, ip?: string) {
    const group = await this.prisma.hotelGroup.findUnique({ where: { id: hotelGroupId } });
    if (!group) throw new NotFoundError('Hotel group not found');
    if (group.deleted_at) throw new ConflictError('Restore this hotel group before reactivating it');
    if (group.is_active) throw new ConflictError('Hotel group is already active');

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.hotelGroup.update({
        where: { id: hotelGroupId },
        data: { is_active: true },
      });
      await this.logAudit(actorId, actorRole, 'MODIFY', 'HOTEL_GROUP', hotelGroupId, { action: 'reactivate', name: group.name }, ip, undefined, undefined, tx);
      return updated;
    });
    return result;
  }

  /**
   * -> DELETED for a group. Soft, as of 2026-08-07.
   *
   * BEHAVIOUR CHANGE: this previously issued a hard `prisma.hotelGroup.delete`,
   * destroying the row and detaching every member hotel via
   * Hotel.hotel_group_id's ON DELETE SET NULL -- irreversible, and it silently
   * orphaned hotels. It is now a soft delete matching Hotel's, so history
   * survives and an admin can restore.
   *
   * Member hotels keep their hotel_group_id: the group still exists, it is
   * simply out of operation. That is what makes restore meaningful -- a hard
   * delete could not put the hotels back.
   *
   * True row removal, if ever needed, belongs in a separate PURGE operation.
   */
  async deleteHotelGroup(hotelGroupId: string, actorId: string, actorRole: string, ip?: string) {
    const group = await this.prisma.hotelGroup.findUnique({ where: { id: hotelGroupId } });
    if (!group) throw new NotFoundError('Hotel group not found');
    if (group.deleted_at) throw new ConflictError('Hotel group is already deleted');

    // Refuse to strand anyone (2026-12-09). Archiving a group together with
    // its hotels and their staff is the designed operation above, and restore
    // undoes it. What must not happen is archiving a group whose staff are
    // based at a hotel that now lives in ANOTHER, live group: they keep
    // working there, but every group-scoped read stops finding them. That is
    // exactly the 2026-12-08 production state (see updateHotel). Staff now
    // move with their hotel, so this guards records left behind by older
    // moves or by a direct edit of a primary hotel.
    const stranded = await this.prisma.employmentRecord.count({
      where: {
        hotel_group_id: hotelGroupId,
        deleted_at: null,
        status: { in: ['ACTIVE', 'PENDING'] },
        primary_hotel: { hotel_group_id: { not: hotelGroupId } },
      },
    });
    if (stranded > 0) {
      throw new ConflictError(
        stranded === 1
          ? '1 staff member in this group works at a hotel that now belongs to another group. Move them to that group first, then delete this one.'
          : `${stranded} staff members in this group work at a hotel that now belongs to another group. Move them to that group first, then delete this one.`
      );
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const updated = await tx.hotelGroup.update({
        where: { id: hotelGroupId },
        data: {
          is_active: false,
          deleted_at: now,
          // Release the Regional Manager with the group. Reported live:
          // archiving a group left it still holding its RM, and because
          // regional_manager_user_id is UNIQUE, that RM could not be assigned
          // to any other group -- while their own profile showed them as
          // unassigned, since the group holding them was archived out of
          // every list. Both halves came from this one missing vacate.
          //
          // Deliberately not undone by restoreHotelGroup(): the person may
          // have moved on or been posted elsewhere in the meantime, so the
          // restore leaves the slot open to be filled explicitly.
          regional_manager_user_id: null,
          regional_manager_assigned_at: null,
          regional_manager_vacated_at: now,
          regional_manager_vacancy_reason: 'TERMINATED',
        },
      });
      if (group.regional_manager_user_id) {
        await tx.regionalManagerAssignmentHistory.updateMany({
          where: {
            hotel_group_id: hotelGroupId,
            regional_manager_user_id: group.regional_manager_user_id,
            unassigned_at: null,
          },
          data: { unassigned_at: now, unassigned_by_id: actorId, reason: 'TERMINATED' },
        });
        // Same reasoning as the hotel path: resolveScope derives an RM's
        // scope from THIS pointer, and note that member hotels keep their
        // hotel_group_id when a group is archived -- so a stale scope claim
        // would still reach real, live hotels until the token expired.
        await bumpTokenGeneration(tx, group.regional_manager_user_id);
      }
      await this.logAudit(actorId, actorRole, 'DELETE', 'HOTEL_GROUP', hotelGroupId, { name: group.name }, ip, undefined, undefined, tx);
      return updated;
    });
    return result;
  }

  /** DELETED -> ACTIVE for a group. Admin restore from the archived view. */
  async restoreHotelGroup(hotelGroupId: string, actorId: string, actorRole: string, ip?: string) {
    const group = await this.prisma.hotelGroup.findUnique({ where: { id: hotelGroupId } });
    if (!group) throw new NotFoundError('Hotel group not found');
    if (!group.deleted_at) throw new ConflictError('Hotel group is not deleted');

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.hotelGroup.update({
        where: { id: hotelGroupId },
        data: { is_active: true, deleted_at: null },
      });
      await this.logAudit(actorId, actorRole, 'MODIFY', 'HOTEL_GROUP', hotelGroupId, { action: 'restore', name: group.name }, ip, undefined, undefined, tx);
      return updated;
    });
    return result;
  }

}

export const crmService = new CrmService();

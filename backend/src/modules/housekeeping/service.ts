import {
  AssignmentStatus,
  Prisma,
  RoomCleaningStatus,
  RoomKind,
  RoomOccupancy,
  RoomStatusSource,
} from '@prisma/client';
import { BaseService } from '../../lib/base-service.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { isHotelInScope, isScopedManagerRole } from '../../lib/scope.js';
import { todayInCalendarTimezone } from '../../lib/utils.js';
import type { UserScope } from '../../lib/jwt.js';
import { roomKey } from '../rooms/types.js';
import { RoomService, roomService as defaultRoomService } from '../rooms/service.js';
import type { BoardDto, BoardRoomDto } from './types.js';
import { INSPECTION_CARRY_DAYS } from './inspection-link.js';
import { isTooFast } from './earned-time.js';

/**
 * Room board (ADR-076, owner decision 2026-12-13).
 *
 * The board is a VIEW over a room inventory plus one row per room per day.
 * It owns occupancy and cleaning status and nothing else: "who cleaned what"
 * stays in RoomLog, written through RoomService.logRoom on Finish, so
 * analytics, reports, the leaderboard, rework and Orla keep a single source.
 *
 * Scope is re-derived from the actor on every call, never taken from input:
 *  - admin: every hotel;
 *  - manager / regional_manager: their JWT scope;
 *  - worker / checker: only hotels where they hold a live shift.
 *
 * WHICH DAY (hardening review 2026-12-13). A cleaner works on their SHIFT's
 * day -- the day RoomLog already uses (logRoom dates a log by
 * assignment.day). Recomputing Berlin "today" per request stranded night
 * shifts: a room started at 23:50 was looked up on the next day's row at
 * 00:10 and could neither be finished nor cancelled. So Start uses the live
 * shift's day, and Cancel/Finish find the caller's own claim on the room on
 * whatever day it was made.
 *
 * WHO SET A STATUS. `status_changed_by_id` is NULL when the status was set by
 * occupancy (or never set): only those rows may be changed by re-saving
 * occupancy. A status set by a person or by the flow is never overwritten by
 * an occupancy save -- before this, a room the manager marked clean by hand
 * went back to unclean on the next save.
 */

export interface Actor {
  userId: string;
  role: string;
  scope?: UserScope | null;
}

const MANAGER_ROLES = new Set(['admin', 'manager', 'regional_manager']);

// Occupancies that mean a room needs cleaning.
const NEEDS_CLEAN = new Set<RoomOccupancy>([
  RoomOccupancy.DEPARTURE,
  RoomOccupancy.STAYOVER,
  RoomOccupancy.DEPARTURE_ARRIVAL,
]);

// Statuses only the flow produces (Start, Finish, inspection). Setting them by
// hand would create a room "in progress" with no cleaner or "awaiting
// inspection" with no log.
const FLOW_ONLY = new Set<RoomCleaningStatus>([RoomCleaningStatus.IN_PROGRESS, RoomCleaningStatus.INSPECTION]);

// How far from today a manager may write occupancy, and anyone may read a
// board. Wide enough for planning and corrections; bounded so a typo'd year
// does not create rows decades away.
const OCCUPANCY_PAST_DAYS = 7;
const OCCUPANCY_FUTURE_DAYS = 60;
const BOARD_PAST_DAYS = 400;
/** Used when a hotel row cannot be read; the column default is the same. */
export const DEFAULT_ROOM_MINUTES = 30;
export const MIN_ROOM_MINUTES = 1;
export const MAX_ROOM_MINUTES = 600;
/** Rooms can be assigned up to this many days ahead (and today). */
const ASSIGN_FUTURE_DAYS = 14;

// Bulk writes run as a handful of set-based statements, but a 2000-room hotel
// still needs headroom over Prisma's 5 s interactive-transaction default.
const BULK_TX = { timeout: 30_000, maxWait: 10_000 } as const;

function toDayDate(day?: string): Date {
  return new Date(`${day ?? todayInCalendarTimezone()}T00:00:00.000Z`);
}

function isoDay(day: Date): string {
  return day.toISOString().slice(0, 10);
}

function daysFromToday(day: Date): number {
  return Math.round((day.getTime() - toDayDate().getTime()) / 86_400_000);
}

function fullName(u: { first_name: string | null; last_name: string | null } | null | undefined): string {
  return u ? [u.first_name, u.last_name].filter(Boolean).join(' ').trim() : '';
}

/** Why a room cannot be (re)assigned now, or null. */
function notAssignable(row: { cleaning_status: RoomCleaningStatus; cleaned_by_id: string | null; room_log_id: string | null; cleaned_by?: { first_name: string | null; last_name: string | null } | null }): string | null {
  const who = fullName(row.cleaned_by);
  if (row.cleaning_status === RoomCleaningStatus.IN_PROGRESS) return who ? `${who} is cleaning it` : 'it is being cleaned';
  if (row.cleaning_status === RoomCleaningStatus.INSPECTION) return 'it is waiting for inspection';
  if (row.room_log_id || row.cleaned_by_id) return who ? `${who} already cleaned it` : 'it was already cleaned';
  return null;
}

/**
 * Hotels the board may offer (owner report, 2026-12-17): "the room board hotel
 * selector is showing all of the hotels, not the active ones". The selector
 * listed every hotel row, deactivated and deleted ones included, so an admin
 * picked from ten hotels, test and placeholder ones among them. A hotel that
 * is switched off or deleted has no one to clean it and no board to run.
 */
const LIVE_HOTEL = { is_active: true, deleted_at: null } as const;

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === 'P2002';
}

export class HousekeepingService extends BaseService {
  constructor(private readonly rooms: RoomService = defaultRoomService) {
    super();
  }

  // ---------------------------------------------------------------- scope --

  /** null = every hotel (admin). */
  private async visibleHotelIds(actor: Actor): Promise<string[] | null> {
    if (actor.role === 'admin') return null;
    if (isScopedManagerRole(actor.role)) {
      const scope = actor.scope ?? null;
      if (scope?.type === 'hotel' && scope.hotel_id) return [scope.hotel_id];
      if (scope?.type === 'hotel_group' && scope.hotel_group_id) {
        const hotels = await this.prisma.hotel.findMany({
          where: { hotel_group_id: scope.hotel_group_id, ...LIVE_HOTEL },
          select: { id: true },
        });
        return hotels.map((h) => h.id);
      }
      return [];
    }
    if (actor.role === 'worker' || actor.role === 'checker') {
      return [...new Set((await this.onSiteShifts(actor)).map((s) => s.hotel_id))];
    }
    return [];
  }

  /**
   * Shifts that put a worker/checker on site now: checked in and not yet
   * checked out, dated today or (for a night shift) yesterday. COMPLETED is
   * deliberately excluded -- a cleaner who has gone home cannot claim rooms
   * they will never finish (security review L6 / correctness #7).
   */
  private async onSiteShifts(actor: Actor, hotelId?: string) {
    const today = toDayDate();
    const yesterday = new Date(today);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    return this.prisma.workerAssignment.findMany({
      where: {
        worker_id: actor.userId,
        ...(hotelId ? { hotel_id: hotelId } : {}),
        day: { gte: yesterday, lte: today },
        status: AssignmentStatus.IN_PROGRESS,
        started_at: { not: null },
        rework_of_assignment_id: null,
      },
      orderBy: [{ day: 'desc' }, { started_at: 'desc' }],
      select: { id: true, hotel_id: true, day: true, started_at: true },
    });
  }

  private async assertManagerOf(actor: Actor, hotelId: string): Promise<void> {
    if (!MANAGER_ROLES.has(actor.role)) throw new ForbiddenError('Only managers can change the room board');
    if (actor.role === 'admin') return;
    if (!(await isHotelInScope(actor.scope ?? null, hotelId))) {
      throw new ForbiddenError('That hotel is not in your scope');
    }
  }

  // ---------------------------------------------------------------- setup --

  async getSetup(actor: Actor, hotelId: string) {
    await this.assertManagerOf(actor, hotelId);
    const [floors, hotel] = await Promise.all([
      this.prisma.hotelFloor.findMany({
        where: { hotel_id: hotelId },
        orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
        include: { rooms: { orderBy: [{ sort_order: 'asc' }, { number: 'asc' }] } },
      }),
      this.prisma.hotel.findUnique({ where: { id: hotelId }, select: { default_room_minutes: true } }),
    ]);
    return {
      hotel_id: hotelId,
      default_room_minutes: hotel?.default_room_minutes ?? DEFAULT_ROOM_MINUTES,
      floors: floors.map((f) => ({
        id: f.id,
        name: f.name,
        rooms: f.rooms.map((r) => ({ id: r.id, number: r.number, kind: r.kind, active: r.active, ideal_minutes: r.ideal_minutes })),
      })),
    };
  }

  /**
   * Bulk import (paste/CSV). Idempotent: a room whose key exists is moved to
   * the given floor and reactivated, never duplicated. Floors are created on
   * first mention, in the order given. Set-based: existing floors and rooms
   * are read once, new ones created with createMany, and only rooms that
   * actually change are updated.
   */
  async importRooms(
    actor: Actor,
    hotelId: string,
    rows: Array<{ floor: string; number: string; kind?: RoomKind }>,
    ip?: string
  ) {
    await this.assertManagerOf(actor, hotelId);
    const hotel = await this.prisma.hotel.findUnique({ where: { id: hotelId }, select: { id: true } });
    if (!hotel) throw new NotFoundError('Hotel not found');

    // Last mention of a key wins, so a pasted list with a duplicate line
    // behaves like the manager's final intent rather than failing.
    const byKey = new Map<string, { floor: string; number: string; kind: RoomKind; order: number }>();
    rows.forEach((r, i) =>
      byKey.set(roomKey(r.number), { number: r.number.trim(), floor: r.floor.trim(), kind: r.kind ?? RoomKind.ROOM, order: i })
    );
    const floorNames = [...new Set([...byKey.values()].map((r) => r.floor))];

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const existingFloors = await tx.hotelFloor.findMany({ where: { hotel_id: hotelId } });
        let nextOrder = existingFloors.reduce((m, f) => Math.max(m, f.sort_order + 1), 0);
        const missingFloors = floorNames.filter((n) => !existingFloors.some((f) => f.name === n));
        if (missingFloors.length) {
          await tx.hotelFloor.createMany({
            data: missingFloors.map((name) => ({ hotel_id: hotelId, name, sort_order: nextOrder++ })),
          });
        }
        const floors = await tx.hotelFloor.findMany({ where: { hotel_id: hotelId, name: { in: floorNames } } });
        const floorId = new Map(floors.map((f) => [f.name, f.id]));

        const existing = await tx.hotelRoom.findMany({ where: { hotel_id: hotelId, room_key: { in: [...byKey.keys()] } } });
        const existingByKey = new Map(existing.map((r) => [r.room_key, r]));
        const toCreate: Prisma.HotelRoomCreateManyInput[] = [];
        let updated = 0;
        for (const [key, r] of byKey) {
          const data = { floor_id: floorId.get(r.floor)!, number: r.number, kind: r.kind, active: true, sort_order: r.order };
          const old = existingByKey.get(key);
          if (!old) {
            toCreate.push({ ...data, hotel_id: hotelId, room_key: key });
          } else if (
            old.floor_id !== data.floor_id || old.number !== data.number || old.kind !== data.kind ||
            !old.active || old.sort_order !== data.sort_order
          ) {
            await tx.hotelRoom.update({ where: { id: old.id }, data });
            updated++;
          }
        }
        if (toCreate.length) await tx.hotelRoom.createMany({ data: toCreate });
        return { created: toCreate.length, updated, unchanged: byKey.size - toCreate.length - updated, floors: floorNames.length };
      }, BULK_TX);
      await this.logAudit(actor.userId, actor.role, 'MODIFY', 'HOTEL_ROOMS', hotelId, { action: 'import_rooms', ...result }, ip);
      return result;
    } catch (error) {
      // Two imports for the same hotel racing each other.
      if (isUniqueViolation(error)) throw new ConflictError('Another room import for this hotel is running. Try again in a moment.');
      throw error;
    }
  }

  /**
   * A DRAFT room list from what workers have already typed at this hotel:
   * distinct logged room numbers not yet on the board. Writes nothing -- the
   * manager reviews it, assigns floors and imports.
   */
  async seedFromHistory(actor: Actor, hotelId: string) {
    await this.assertManagerOf(actor, hotelId);
    const [logged, known] = await Promise.all([
      this.prisma.roomLog.findMany({
        where: { hotel_id: hotelId },
        distinct: ['room_key'],
        select: { room_key: true, room_number: true },
        orderBy: { room_key: 'asc' },
      }),
      this.prisma.hotelRoom.findMany({ where: { hotel_id: hotelId }, select: { room_key: true } }),
    ]);
    const knownKeys = new Set(known.map((k) => k.room_key));
    return { hotel_id: hotelId, rooms: logged.filter((l) => !knownKeys.has(l.room_key)).map((l) => l.room_number) };
  }

  async updateHotelRoom(
    actor: Actor,
    roomId: string,
    patch: { number?: string; floor?: string; kind?: RoomKind; active?: boolean; ideal_minutes?: number | null },
    ip?: string
  ) {
    const room = await this.prisma.hotelRoom.findUnique({ where: { id: roomId } });
    if (!room) throw new NotFoundError('Room not found');
    await this.assertManagerOf(actor, room.hotel_id);
    const data: Prisma.HotelRoomUncheckedUpdateInput = {};
    if (patch.number !== undefined) {
      data.number = patch.number.trim();
      data.room_key = roomKey(patch.number);
    }
    if (patch.kind !== undefined) data.kind = patch.kind;
    if (patch.active !== undefined) data.active = patch.active;
    if (patch.ideal_minutes !== undefined) data.ideal_minutes = patch.ideal_minutes;
    try {
      if (patch.floor !== undefined) {
        // Upserted by name within THIS room's hotel, so a room can never be
        // put on another hotel's floor.
        const floor = await this.prisma.hotelFloor.upsert({
          where: { hotel_id_name: { hotel_id: room.hotel_id, name: patch.floor.trim() } },
          create: { hotel_id: room.hotel_id, name: patch.floor.trim() },
          update: {},
        });
        data.floor_id = floor.id;
      }
      const updated = await this.prisma.hotelRoom.update({ where: { id: roomId }, data });
      await this.logAudit(actor.userId, actor.role, 'MODIFY', 'HOTEL_ROOM', roomId, { action: 'update_room' }, ip,
        { number: room.number, active: room.active }, { number: updated.number, active: updated.active });
      return { id: updated.id, number: updated.number, kind: updated.kind, active: updated.active, floor_id: updated.floor_id, ideal_minutes: updated.ideal_minutes };
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(patch.number !== undefined ? 'Another room at this hotel already has that number' : 'Please try again');
      }
      throw error;
    }
  }

  /** "N of M hotels ready": hotels in scope with at least one active room. */
  async readiness(actor: Actor) {
    if (!MANAGER_ROLES.has(actor.role)) throw new ForbiddenError('Only managers can see room setup');
    const visible = await this.visibleHotelIds(actor);
    const hotels = await this.prisma.hotel.findMany({
      where: visible === null ? {} : { id: { in: visible } },
      select: { id: true, name: true, _count: { select: { rooms: { where: { active: true } } } } },
      orderBy: { name: 'asc' },
    });
    const list = hotels.map((h) => ({ id: h.id, name: h.name, rooms: h._count.rooms }));
    return { ready: list.filter((h) => h.rooms > 0).length, total: list.length, hotels: list };
  }

  /**
   * Which of the caller's hotels still have no occupancy for today (owner,
   * 2026-12-13: "when manager logs in everyday he should be prompted to
   * update the status of rooms in the chatbot"). Read by the web and the
   * manager app once per Berlin day to decide whether Orla opens with the
   * reminder.
   *
   * Only hotels WITH a room list: a hotel not on the board has nothing to
   * set, and nagging about it would teach the manager to dismiss the prompt.
   * "Not set" means no room has any occupancy today; a manager who set half
   * the rooms has started, and the board shows the rest.
   *
   * Admins get an empty list. They see every hotel and are not the people
   * who save a hotel's day; a reminder listing thirty hotels would be noise.
   */
  async todayPrompt(actor: Actor) {
    if (!MANAGER_ROLES.has(actor.role)) throw new ForbiddenError('Only managers set occupancy');
    const day = toDayDate();
    if (actor.role === 'admin') return { day: isoDay(day), hotels: [] };
    const visible = await this.visibleHotelIds(actor);
    const yesterday = new Date(day);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const hotels = await this.prisma.hotel.findMany({
      where: {
        ...(visible === null ? {} : { id: { in: visible } }),
        is_active: true,
        rooms: { some: { active: true } },
        room_days: { none: { day, occupancy: { in: Object.values(RoomOccupancy) } } },
      },
      select: {
        id: true,
        name: true,
        room_days: { where: { day: yesterday, occupancy: { in: Object.values(RoomOccupancy) } }, select: { id: true }, take: 1 },
      },
      orderBy: { name: 'asc' },
    });
    return {
      day: isoDay(day),
      hotels: hotels.map((h) => ({ id: h.id, name: h.name, yesterday_set: h.room_days.length > 0 })),
    };
  }

  // ---------------------------------------------------------------- board --

  async board(actor: Actor, query: { hotel_id?: string; day?: string; status?: RoomCleaningStatus }): Promise<BoardDto> {
    const visible = await this.visibleHotelIds(actor);
    const onSiteRole = actor.role === 'worker' || actor.role === 'checker';
    const shifts = onSiteRole ? await this.onSiteShifts(actor, query.hotel_id) : [];

    // Day: explicit, else (for someone on shift) their shift's day, else today.
    let day = toDayDate(query.day);
    if (!query.day && shifts[0]) day = shifts[0].day;
    if (onSiteRole) {
      // On-site roles see only the day(s) their live shift covers.
      if (query.day && !shifts.some((s) => isoDay(s.day) === query.day)) {
        throw new ForbiddenError('You can only see the board for the shift you are on');
      }
    } else if (daysFromToday(day) < -BOARD_PAST_DAYS || daysFromToday(day) > OCCUPANCY_FUTURE_DAYS) {
      throw new ValidationError('That day is outside the range the board covers');
    }

    const hotels = await this.prisma.hotel.findMany({
      where: visible === null ? LIVE_HOTEL : { id: { in: visible }, ...LIVE_HOTEL },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    let hotelId = query.hotel_id;
    if (hotelId) {
      if (visible !== null && !visible.includes(hotelId)) throw new ForbiddenError('That hotel is not in your scope');
    } else if (hotels.length === 1) {
      // The common case for a cleaner or checker: one hotel today, so open it.
      hotelId = hotels[0]!.id;
    } else if (onSiteRole && shifts[0]) {
      // Checked in at two hotels -- typically a shift at the first one never
      // checked out. This returned no hotel, and the worker app read "no
      // hotel" as "check in first" while they stood in a checked-in shift
      // (review 2026-12-14). Open the shift they started most recently
      // (onSiteShifts is newest first); its day is already the one chosen.
      hotelId = shifts[0].hotel_id;
    }
    const empty: BoardDto = { hotel: null, day: isoDay(day), hotels, floors: [] };
    if (!hotelId) return empty;
    const hotel = hotels.find((h) => h.id === hotelId) ??
      (await this.prisma.hotel.findUnique({ where: { id: hotelId }, select: { id: true, name: true } }));
    if (!hotel) throw new NotFoundError('Hotel not found');

    const [floors, typedLogs] = await Promise.all([
      this.prisma.hotelFloor.findMany({
        where: { hotel_id: hotelId },
        orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
        include: {
          rooms: {
            where: { active: true },
            orderBy: [{ sort_order: 'asc' }, { number: 'asc' }],
            include: {
              days: {
                where: { day },
                include: { cleaned_by: { select: { id: true, first_name: true, last_name: true } } },
              },
            },
          },
        },
      }),
      // Rooms typed in the old flow (older app binaries stay in use until the
      // cutover is adopted). Without this the board said "unclean" for a room
      // a cleaner had already logged, and a second cleaner could Start it.
      this.prisma.roomLog.findMany({
        where: { hotel_id: hotelId, day },
        select: { id: true, room_key: true, verification_id: true, logged_at: true, worker: { select: { id: true, first_name: true, last_name: true } } },
      }),
    ]);
    const typedByKey = new Map(typedLogs.map((l) => [l.room_key, l]));

    const assigneeIds = [...new Set(floors.flatMap((f) => f.rooms.map((r) => r.days[0]?.assigned_to_id).filter((x): x is string => !!x)))];
    const [liveAssignees, hotelMinutes, assigneeRows] = await Promise.all([
      this.liveShiftHolders(hotelId, day, assigneeIds),
      this.prisma.hotel.findUnique({ where: { id: hotelId }, select: { default_room_minutes: true } }),
      assigneeIds.length
        ? this.prisma.user.findMany({ where: { id: { in: assigneeIds } }, select: { id: true, first_name: true, last_name: true } })
        : Promise.resolve([]),
    ]);
    const assigneeName = new Map(assigneeRows.map((u) => [u.id, fullName(u)]));
    const defaultMinutes = hotelMinutes?.default_room_minutes ?? DEFAULT_ROOM_MINUTES;
    const staff = onSiteRole ? [] : await this.cleanersOnShift(hotelId, day);

    // The caller's own open rework, by the room log the check was made on.
    // Only the caller's: a worker must not open someone else's rework, and a
    // manager's board does not need it. One query for the whole board.
    const logIds = [
      ...floors.flatMap((f) => f.rooms.map((r) => r.days[0]?.room_log_id).filter((id): id is string => !!id)),
      ...typedLogs.map((l) => l.id),
    ];
    const reworkByLog = new Map<string, string>();
    if (logIds.length > 0) {
      const open = await this.prisma.workerAssignment.findMany({
        where: {
          worker_id: actor.userId,
          status: { notIn: [AssignmentStatus.CANCELLED, AssignmentStatus.REASSIGNED] },
          rework_verification: {
            rework_required: true,
            rework_completed_at: null,
            room_log: { id: { in: logIds } },
          },
          // A round the expiry job wrote off is closed: completing it is
          // refused, so the board must not offer it (review 2026-12-14).
          rework_round: { some: { completed_at: null, cancelled_at: null } },
        },
        orderBy: { day: 'desc' },
        select: { id: true, rework_verification: { select: { room_log: { select: { id: true } } } } },
      });
      for (const a of open) {
        const logId = a.rework_verification?.room_log?.id;
        if (logId && !reworkByLog.has(logId)) reworkByLog.set(logId, a.id);
      }
    }

    // Rooms still waiting for inspection from the days before (owner report
    // 2026-12-15, the "deadlock" -- see INSPECTION_CARRY_DAYS). Only on the
    // inspection view, and only when looking at today: a past day's board
    // shows that day as it was.
    const carried = new Map<string, BoardRoomDto[]>();
    if (query.status === RoomCleaningStatus.INSPECTION && daysFromToday(day) === 0) {
      const since = new Date(day);
      since.setUTCDate(since.getUTCDate() - INSPECTION_CARRY_DAYS);
      const rows = await this.prisma.roomDay.findMany({
        where: {
          hotel_id: hotelId,
          day: { gte: since, lt: day },
          cleaning_status: RoomCleaningStatus.INSPECTION,
          room_log_id: { not: null },
          room: { active: true },
        },
        orderBy: { day: 'asc' },
        include: {
          room: { select: { id: true, number: true, kind: true, floor_id: true } },
          cleaned_by: { select: { id: true, first_name: true, last_name: true } },
        },
      });
      for (const d of rows) {
        const list = carried.get(d.room.floor_id) ?? [];
        list.push({
          room_id: d.room.id,
          room_day_id: d.id,
          number: d.room.number,
          kind: d.room.kind,
          occupancy: d.occupancy,
          cleaning_status: d.cleaning_status,
          cleaned_by: d.cleaned_by ? { id: d.cleaned_by.id, name: fullName(d.cleaned_by) } : null,
          cleaning_started_at: d.cleaning_started_at?.toISOString() ?? null,
          cleaning_finished_at: d.cleaning_finished_at?.toISOString() ?? null,
          room_log_id: d.room_log_id,
          mine: d.cleaned_by_id === actor.userId,
          note: d.note,
          from_typed_log: false,
          rework_assignment_id: null,
          carried_over_from: isoDay(d.day),
          assigned_to: null,
          assignee_on_shift: false,
          assigned_to_me: false,
          ideal_minutes: d.ideal_minutes_snapshot ?? DEFAULT_ROOM_MINUTES,
          actual_minutes: d.actual_minutes,
          too_fast: isTooFast(d.actual_minutes, d.ideal_minutes_snapshot ?? DEFAULT_ROOM_MINUTES),
        });
        carried.set(d.room.floor_id, list);
      }
    }

    return {
      hotel,
      day: isoDay(day),
      hotels,
      staff,
      default_room_minutes: defaultMinutes,
      floors: floors
        .map((f) => {
          const rooms: BoardRoomDto[] = f.rooms.map((r) => {
            const d = r.days[0];
            const typed = typedByKey.get(r.room_key);
            // A typed log with no board link means the room was cleaned
            // outside the board: show it as such.
            const viaTyped = !!typed && (!d || !d.room_log_id) && d?.cleaning_status !== RoomCleaningStatus.IN_PROGRESS;
            const status = viaTyped
              ? (typed!.verification_id ? RoomCleaningStatus.CLEAN : RoomCleaningStatus.INSPECTION)
              : d?.cleaning_status ?? null;
            const cleaner = viaTyped ? typed!.worker : d?.cleaned_by;
            return {
              room_id: r.id,
              room_day_id: d?.id ?? null,
              number: r.number,
              kind: r.kind,
              occupancy: d?.occupancy ?? null,
              cleaning_status: status,
              cleaned_by: cleaner ? { id: cleaner.id, name: fullName(cleaner) } : null,
              cleaning_started_at: viaTyped ? null : d?.cleaning_started_at?.toISOString() ?? null,
              cleaning_finished_at: viaTyped ? typed!.logged_at.toISOString() : d?.cleaning_finished_at?.toISOString() ?? null,
              room_log_id: viaTyped ? typed!.id : d?.room_log_id ?? null,
              mine: cleaner?.id === actor.userId,
              note: d?.note ?? null,
              from_typed_log: viaTyped,
              rework_assignment_id: reworkByLog.get((viaTyped ? typed!.id : d?.room_log_id) ?? '') ?? null,
              assigned_to: d?.assigned_to_id ? { id: d.assigned_to_id, name: assigneeName.get(d.assigned_to_id) ?? '' } : null,
              assignee_on_shift: !!d?.assigned_to_id && liveAssignees.has(d.assigned_to_id),
              assigned_to_me: d?.assigned_to_id === actor.userId,
              ideal_minutes: d?.ideal_minutes_snapshot ?? r.ideal_minutes ?? defaultMinutes,
              // A colleague's speed is theirs: a worker sees actual minutes on
              // their own rooms only (review 2026-12-15 -- summed, it is the
              // basis of a peer's earned time). Checkers and managers see all.
              actual_minutes: actor.role === 'worker' && cleaner?.id !== actor.userId ? null : d?.actual_minutes ?? null,
              // D10: same visibility as actual_minutes -- never a colleague's.
              too_fast:
                !(actor.role === 'worker' && cleaner?.id !== actor.userId) &&
                isTooFast(d?.actual_minutes, d?.ideal_minutes_snapshot ?? r.ideal_minutes ?? defaultMinutes),
            };
          });
          const earlier = carried.get(f.id) ?? [];
          const filtered = [...earlier, ...(query.status ? rooms.filter((r) => r.cleaning_status === query.status) : rooms)];
          return {
            id: f.id,
            name: f.name,
            counts: {
              departures: rooms.filter((r) => r.occupancy === RoomOccupancy.DEPARTURE || r.occupancy === RoomOccupancy.DEPARTURE_ARRIVAL).length,
              stayovers: rooms.filter((r) => r.occupancy === RoomOccupancy.STAYOVER).length,
              arrivals: rooms.filter((r) => r.occupancy === RoomOccupancy.ARRIVAL || r.occupancy === RoomOccupancy.DEPARTURE_ARRIVAL).length,
              unclean: rooms.filter((r) => r.cleaning_status === RoomCleaningStatus.UNCLEAN).length,
              inspection: rooms.filter((r) => r.cleaning_status === RoomCleaningStatus.INSPECTION).length + earlier.length,
              not_set: rooms.filter((r) => r.cleaning_status === null).length,
            },
            rooms: filtered,
          };
        })
        // A status filter (the checker's "waiting for inspection") hides
        // floors with nothing to show rather than listing empty headings.
        .filter((f) => !query.status || f.rooms.length > 0),
    };
  }

  // ------------------------------------------------------------ occupancy --

  /**
   * The manager's daily occupancy. Rooms are named by number as people say
   * them; unknown numbers come back in `unknown` and nothing is created.
   *
   * Only a status nobody set by hand is changed (status_changed_by_id null):
   *  - departure / stayover / departure+arrival -> UNCLEAN, unless the room
   *    was already cleaned today (board link or a typed log);
   *  - correcting such a room to vacant / arrival / occupied reverts the
   *    UNCLEAN it caused, unless someone has started it.
   * Set-based: one read, then createMany / grouped updateMany, so a whole
   * hotel saves well inside the transaction timeout.
   */
  async setOccupancy(
    actor: Actor,
    input: { hotel_id: string; day?: string; rooms: Array<{ room: string; occupancy: RoomOccupancy }> },
    source: RoomStatusSource = RoomStatusSource.APP,
    ip?: string
  ) {
    await this.assertManagerOf(actor, input.hotel_id);
    const day = toDayDate(input.day);
    const offset = daysFromToday(day);
    if (offset < -OCCUPANCY_PAST_DAYS || offset > OCCUPANCY_FUTURE_DAYS) {
      throw new ValidationError(`Occupancy can be set from ${OCCUPANCY_PAST_DAYS} days ago to ${OCCUPANCY_FUTURE_DAYS} days ahead`);
    }
    const wanted = new Map(input.rooms.map((r) => [roomKey(r.room), r.occupancy]));
    const rooms = await this.prisma.hotelRoom.findMany({
      where: { hotel_id: input.hotel_id, active: true, room_key: { in: [...wanted.keys()] } },
      select: { id: true, room_key: true },
    });
    const found = new Set(rooms.map((r) => r.room_key));
    const unknown = input.rooms.filter((r) => !found.has(roomKey(r.room))).map((r) => r.room);
    const now = new Date();

    const result = await this.prisma.$transaction(async (tx) => {
      const [current, typed] = await Promise.all([
        tx.roomDay.findMany({ where: { room_id: { in: rooms.map((r) => r.id) }, day } }),
        tx.roomLog.findMany({ where: { hotel_id: input.hotel_id, day, room_key: { in: [...found] } }, select: { room_key: true } }),
      ]);
      const currentByRoom = new Map(current.map((c) => [c.room_id, c]));
      const typedKeys = new Set(typed.map((t) => t.room_key));

      const creates: Prisma.RoomDayCreateManyInput[] = [];
      // Updates grouped by their exact payload, so each group is one updateMany.
      const groups = new Map<string, { ids: string[]; data: Prisma.RoomDayUpdateManyMutationInput }>();
      const statusChanges: Array<{ room_id: string; from: RoomCleaningStatus | null; to: RoomCleaningStatus }> = [];
      const addUpdate = (id: string, data: Prisma.RoomDayUpdateManyMutationInput) => {
        const k = JSON.stringify(data);
        const g = groups.get(k) ?? { ids: [], data };
        g.ids.push(id);
        groups.set(k, g);
      };

      for (const room of rooms) {
        const occupancy = wanted.get(room.room_key)!;
        const row = currentByRoom.get(room.id);
        const cleanedToday = typedKeys.has(room.room_key) || !!row?.room_log_id;
        const occupancyFields = { occupancy, occupancy_set_by_id: actor.userId, occupancy_set_at: now };
        if (!row) {
          const status = NEEDS_CLEAN.has(occupancy) && !cleanedToday ? RoomCleaningStatus.UNCLEAN : RoomCleaningStatus.CLEAN;
          creates.push({ room_id: room.id, hotel_id: input.hotel_id, day, ...occupancyFields, cleaning_status: status, status_changed_at: now });
          if (status === RoomCleaningStatus.UNCLEAN) statusChanges.push({ room_id: room.id, from: null, to: status });
          continue;
        }
        const autoManaged = row.status_changed_by_id === null && !row.cleaned_by_id;
        let to: RoomCleaningStatus | null = null;
        if (autoManaged && NEEDS_CLEAN.has(occupancy) && row.cleaning_status === RoomCleaningStatus.CLEAN && !cleanedToday) {
          to = RoomCleaningStatus.UNCLEAN;
        } else if (autoManaged && !NEEDS_CLEAN.has(occupancy) && row.cleaning_status === RoomCleaningStatus.UNCLEAN) {
          to = RoomCleaningStatus.CLEAN;
        }
        if (to) {
          addUpdate(row.id, { ...occupancyFields, cleaning_status: to, status_changed_at: now });
          statusChanges.push({ room_id: room.id, from: row.cleaning_status, to });
        } else if (row.occupancy !== occupancy) {
          addUpdate(row.id, occupancyFields);
        }
      }

      // skipDuplicates: a row created concurrently (a worker's DND, another
      // save) is not an error; that room simply keeps the other write.
      if (creates.length) await tx.roomDay.createMany({ data: creates, skipDuplicates: true });
      for (const g of groups.values()) await tx.roomDay.updateMany({ where: { id: { in: g.ids } }, data: g.data });
      if (statusChanges.length) {
        const ids = await tx.roomDay.findMany({
          where: { day, room_id: { in: statusChanges.map((c) => c.room_id) } },
          select: { id: true, room_id: true },
        });
        const idByRoom = new Map(ids.map((r) => [r.room_id, r.id]));
        await tx.roomStatusEvent.createMany({
          data: statusChanges
            .filter((c) => idByRoom.has(c.room_id))
            .map((c) => ({ room_day_id: idByRoom.get(c.room_id)!, from_status: c.from, to_status: c.to, actor_id: actor.userId, source })),
        });
      }
      return {
        marked_unclean: statusChanges.filter((c) => c.to === RoomCleaningStatus.UNCLEAN).length,
        marked_clean: statusChanges.filter((c) => c.to === RoomCleaningStatus.CLEAN).length,
      };
    }, BULK_TX);

    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_OCCUPANCY', input.hotel_id,
      { action: 'set_occupancy', day: isoDay(day), rooms: rooms.length, unknown: unknown.length, source }, ip);
    return { day: isoDay(day), updated: rooms.length, ...result, unknown };
  }

  // ------------------------------------------------------------- cleaning --

  private async roomOf(roomId: string) {
    const room = await this.prisma.hotelRoom.findUnique({ where: { id: roomId } });
    if (!room || !room.active) throw new NotFoundError('Room not found');
    return room;
  }

  /** The caller's own live claim on a room, on whatever day it was made. */
  private async ownClaim(actor: Actor, roomId: string) {
    return this.prisma.roomDay.findFirst({
      where: { room_id: roomId, cleaned_by_id: actor.userId, cleaning_status: RoomCleaningStatus.IN_PROGRESS },
      orderBy: { day: 'desc' },
    });
  }

  /**
   * Start = claim, on the cleaner's live shift's day. Atomic: the row moves
   * UNCLEAN -> IN_PROGRESS only if nobody holds it, so two cleaners tapping
   * the same room cannot both win; the loser is told who has it.
   */
  async startRoom(actor: Actor, roomId: string, ip?: string, source: RoomStatusSource = RoomStatusSource.APP) {
    if (actor.role !== 'worker') throw new ForbiddenError('Only cleaners start rooms');
    const room = await this.roomOf(roomId);
    const shift = (await this.onSiteShifts(actor, room.hotel_id))[0];
    if (!shift) throw new ValidationError('Check in to your shift at this hotel before starting a room');
    // HK-1 (2026-12-20 audit): Finish logs the room through rooms/service.ts,
    // which refuses before the shift's start; Start did not, so a future-dated
    // check-in let a room be claimed and then never finished -- stranded
    // IN_PROGRESS under one cleaner. Same rule, same words, at the door.
    if (shift.started_at && new Date() < shift.started_at) {
      throw new ValidationError('Your shift has not started yet -- you can log rooms once it does');
    }
    const day = shift.day;

    // Already cleaned and logged today in the old flow: refuse, naming who.
    const typed = await this.prisma.roomLog.findUnique({
      where: { hotel_id_day_room_key: { hotel_id: room.hotel_id, day, room_key: room.room_key } },
      include: { worker: { select: { first_name: true, last_name: true } } },
    });
    const row0 = await this.prisma.roomDay.findUnique({ where: { room_id_day: { room_id: room.id, day } } });
    if (typed && row0?.room_log_id !== typed.id) {
      const name = fullName(typed.worker);
      throw new ConflictError(name ? `Room ${room.number} was already logged today by ${name}` : `Room ${room.number} was already logged today`);
    }

    // Reserved for someone else (owner, 2026-12-15): refused while the
    // assignee is on a live shift here that day. A reservation whose holder's
    // shift was cancelled, reassigned, a no-show or checked out no longer
    // binds -- otherwise the room could never be cleaned (no release hook in
    // the dozen places a shift changes status could keep up). The claim
    // below only accepts the assignee it was checked against, so a manager
    // re-assigning in between makes this Start miss rather than win.
    const reservation = await this.reservationBlock(row0, actor, room.hotel_id, day);
    if (reservation.blockedBy) {
      throw new ConflictError(`Room ${room.number} is assigned to ${reservation.blockedBy}`);
    }
    const assigneeOk: Prisma.RoomDayWhereInput[] = [{ assigned_to_id: null }, { assigned_to_id: actor.userId }];
    if (reservation.stale) assigneeOk.push({ assigned_to_id: reservation.stale });

    const now = new Date();
    const claimedId = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.roomDay.updateMany({
        where: { room_id: room.id, day, cleaning_status: RoomCleaningStatus.UNCLEAN, cleaned_by_id: null, OR: assigneeOk },
        data: {
          cleaning_status: RoomCleaningStatus.IN_PROGRESS,
          cleaned_by_id: actor.userId,
          cleaning_started_at: now,
          cleaning_finished_at: null,
          status_changed_by_id: actor.userId,
          status_changed_at: now,
        },
      });
      if (claimed.count === 0) return null;
      const row = await tx.roomDay.findUniqueOrThrow({ where: { room_id_day: { room_id: room.id, day } } });
      await tx.roomStatusEvent.create({
        data: { room_day_id: row.id, from_status: RoomCleaningStatus.UNCLEAN, to_status: RoomCleaningStatus.IN_PROGRESS, actor_id: actor.userId, source },
      });
      return row.id;
    });

    if (!claimedId) {
      const row = await this.prisma.roomDay.findUnique({
        where: { room_id_day: { room_id: room.id, day } },
        include: { cleaned_by: { select: { first_name: true, last_name: true } } },
      });
      if (row?.cleaning_status === RoomCleaningStatus.IN_PROGRESS && row.cleaned_by_id) {
        if (row.cleaned_by_id === actor.userId) return { room_day_id: row.id, day: isoDay(day), cleaning_status: row.cleaning_status };
        const name = fullName(row.cleaned_by);
        throw new ConflictError(name ? `Room ${room.number} is already being cleaned by ${name}` : `Room ${room.number} is already being cleaned`);
      }
      // Assigned to someone else between the check above and the claim.
      const again = await this.reservationBlock(row, actor, room.hotel_id, day);
      if (again.blockedBy) throw new ConflictError(`Room ${room.number} is assigned to ${again.blockedBy}`);
      throw new ConflictError(`Room ${room.number} does not need cleaning right now`);
    }
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_DAY', claimedId, { action: 'start_room', room: room.number, day: isoDay(day), source }, ip);
    return { room_day_id: claimedId, day: isoDay(day), cleaning_status: RoomCleaningStatus.IN_PROGRESS };
  }

  /** Undo a Start (tapped the wrong room): releases the caller's own claim. */
  async cancelStart(actor: Actor, roomId: string, ip?: string, source: RoomStatusSource = RoomStatusSource.APP) {
    if (actor.role !== 'worker') throw new ForbiddenError('Only cleaners start rooms');
    const room = await this.roomOf(roomId);
    const claim = await this.ownClaim(actor, room.id);
    if (!claim) throw new ConflictError(`You are not cleaning room ${room.number}`);
    const released = await this.prisma.$transaction(async (tx) => {
      const r = await tx.roomDay.updateMany({
        where: { id: claim.id, cleaning_status: RoomCleaningStatus.IN_PROGRESS, cleaned_by_id: actor.userId },
        data: { cleaning_status: RoomCleaningStatus.UNCLEAN, cleaned_by_id: null, cleaning_started_at: null, status_changed_by_id: actor.userId, status_changed_at: new Date() },
      });
      if (r.count === 1) {
        await tx.roomStatusEvent.create({
          data: { room_day_id: claim.id, from_status: RoomCleaningStatus.IN_PROGRESS, to_status: RoomCleaningStatus.UNCLEAN, actor_id: actor.userId, source },
        });
      }
      return r.count;
    });
    if (released === 0) throw new ConflictError(`You are not cleaning room ${room.number}`);
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_DAY', claim.id, { action: 'cancel_start', room: room.number }, ip);
    return { room_day_id: claim.id, cleaning_status: RoomCleaningStatus.UNCLEAN };
  }

  /**
   * Finish: hand the room to the checker (INSPECTION), with a RoomLog behind it.
   *
   * Which log:
   *  - the room already has one from earlier today (a manager sent it back
   *    for a re-clean): reuse it. RoomLog is one per room per day by owner
   *    decision, and re-cleans are recorded as status events, not new logs;
   *  - this cleaner already logged it on this shift (a retried Finish whose
   *    first attempt died after logRoom): link that log;
   *  - otherwise write one through RoomService.logRoom, with every shift
   *    guard and the duplicate block. If logRoom refuses, the room stays
   *    IN_PROGRESS and the reason goes back unchanged.
   * If the room changed under the cleaner (a manager override), the RoomLog
   * still stands -- the work was done -- and the cleaner is told, never sent
   * a success.
   */
  async finishRoom(actor: Actor, roomId: string, ip?: string, source: RoomStatusSource = RoomStatusSource.APP) {
    if (actor.role !== 'worker') throw new ForbiddenError('Only cleaners finish rooms');
    const room = await this.roomOf(roomId);
    const claim = await this.ownClaim(actor, room.id);
    if (!claim) throw new ConflictError(`Start room ${room.number} before finishing it`);

    let logId = claim.room_log_id;
    if (!logId) {
      const existing = await this.prisma.roomLog.findUnique({
        where: { hotel_id_day_room_key: { hotel_id: room.hotel_id, day: claim.day, room_key: room.room_key } },
        include: { worker: { select: { first_name: true, last_name: true } } },
      });
      if (existing && existing.worker_id === actor.userId) {
        logId = existing.id;
      } else if (existing) {
        const name = fullName(existing.worker);
        throw new ConflictError(name ? `Room ${room.number} was already logged today by ${name}` : `Room ${room.number} was already logged today`);
      } else {
        // The shift the claim was made on (same day). logRoom re-checks the
        // shift window, including the two hours after check-out.
        const shift = await this.prisma.workerAssignment.findFirst({
          where: {
            worker_id: actor.userId,
            hotel_id: room.hotel_id,
            day: claim.day,
            status: { in: [AssignmentStatus.IN_PROGRESS, AssignmentStatus.COMPLETED] },
            rework_of_assignment_id: null,
          },
          orderBy: { started_at: 'desc' },
          select: { id: true },
        });
        if (!shift) throw new ValidationError('Your shift for this room could not be found');
        logId = (await this.rooms.logRoom(shift.id, room.number, actor, ip)).id;
      }
    }

    const now = new Date();
    // Ideal vs actual (owner, 2026-12-15). The ideal minutes are frozen at
    // the FIRST finish only: a rework re-clean keeps the snapshot it already
    // has, so it earns nothing extra and a later edit changes no past shift.
    // Actual is server time Start -> Finish, at least one minute.
    const actualMinutes = claim.cleaning_started_at
      ? Math.max(1, Math.round((now.getTime() - claim.cleaning_started_at.getTime()) / 60_000))
      : null;
    const hotelMins = await this.prisma.hotel.findUnique({ where: { id: room.hotel_id }, select: { default_room_minutes: true } });
    const idealNow = room.ideal_minutes ?? hotelMins?.default_room_minutes ?? DEFAULT_ROOM_MINUTES;
    const snapshot: number | undefined = claim.ideal_minutes_snapshot === null ? idealNow : undefined;
    const moved = await this.prisma.$transaction(async (tx) => {
      const r = await tx.roomDay.updateMany({
        where: {
          id: claim.id,
          cleaning_status: RoomCleaningStatus.IN_PROGRESS,
          cleaned_by_id: actor.userId,
          // Written only while still empty, even if two finishes race.
          ...(snapshot !== undefined ? { ideal_minutes_snapshot: null } : {}),
        },
        data: {
          cleaning_status: RoomCleaningStatus.INSPECTION,
          cleaning_finished_at: now,
          actual_minutes: actualMinutes,
          ...(snapshot !== undefined ? { ideal_minutes_snapshot: snapshot } : {}),
          room_log_id: logId,
          status_changed_by_id: actor.userId,
          status_changed_at: now,
        },
      });
      if (r.count === 1) {
        await tx.roomStatusEvent.create({
          data: { room_day_id: claim.id, from_status: RoomCleaningStatus.IN_PROGRESS, to_status: RoomCleaningStatus.INSPECTION, actor_id: actor.userId, source },
        });
        // Earned time lives on the cleaner's own log, frozen at the first
        // Finish that wrote it (review 2026-12-15). A manager re-clean clears
        // cleaned_by on the day row; the log, and so the minutes, stay with
        // whoever did the work. The same cleaner restarting reuses the log,
        // and `ideal_minutes: null` keeps it from counting twice.
        await tx.roomLog.updateMany({ where: { id: logId!, ideal_minutes: null }, data: { ideal_minutes: idealNow } });
      }
      return r.count;
    });
    if (moved === 0) {
      throw new ConflictError(`Room ${room.number} was changed by a manager while you were cleaning. Your work is logged; ask your manager about this room.`);
    }
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_DAY', claim.id, { action: 'finish_room', room: room.number, room_log_id: logId, source }, ip);
    return { room_day_id: claim.id, cleaning_status: RoomCleaningStatus.INSPECTION, room_log_id: logId };
  }

  // ----------------------------------------------------------- assignment --

  /**
   * Is someone else's reservation stopping this actor from starting the room?
   * blockedBy = the assignee's name while they hold a live shift at this
   * hotel on this day; stale = an assignee who no longer does (their
   * reservation is void and the claim may take it over).
   */
  private async reservationBlock(
    row: { assigned_to_id: string | null } | null,
    actor: Actor,
    hotelId: string,
    day: Date
  ): Promise<{ blockedBy: string | null; stale: string | null }> {
    const holder = row?.assigned_to_id;
    if (!holder || holder === actor.userId) return { blockedBy: null, stale: null };
    const live = await this.liveShiftHolders(hotelId, day, [holder]);
    if (!live.has(holder)) return { blockedBy: null, stale: holder };
    const u = await this.prisma.user.findUnique({ where: { id: holder }, select: { first_name: true, last_name: true } });
    return { blockedBy: fullName(u) || 'another cleaner', stale: null };
  }

  /** Cleaners (WORKER role) with a live normal shift at this hotel that day, by name. */
  private async cleanersOnShift(hotelId: string, day: Date): Promise<Array<{ id: string; name: string }>> {
    const rows = await this.prisma.workerAssignment.findMany({
      where: {
        hotel_id: hotelId,
        day,
        status: { in: [AssignmentStatus.CONFIRMED, AssignmentStatus.IN_PROGRESS] },
        rework_of_assignment_id: null,
        worker: { role: 'WORKER' },
      },
      select: { worker: { select: { id: true, first_name: true, last_name: true } } },
    });
    const byId = new Map(rows.map((r) => [r.worker.id, { id: r.worker.id, name: fullName(r.worker) }]));
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Of these users, who holds a live (confirmed or started) normal shift at this hotel on this day. */
  private async liveShiftHolders(hotelId: string, day: Date, userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const rows = await this.prisma.workerAssignment.findMany({
      where: {
        worker_id: { in: userIds },
        hotel_id: hotelId,
        day,
        status: { in: [AssignmentStatus.CONFIRMED, AssignmentStatus.IN_PROGRESS] },
        rework_of_assignment_id: null,
      },
      select: { worker_id: true },
    });
    return new Set(rows.map((r) => r.worker_id));
  }

  private assignDay(dayIso?: string): Date {
    const day = toDayDate(dayIso);
    const offset = daysFromToday(day);
    if (offset < 0 || offset > ASSIGN_FUTURE_DAYS) {
      throw new ValidationError(`Rooms can be assigned for today up to ${ASSIGN_FUTURE_DAYS} days ahead`);
    }
    return day;
  }

  /**
   * Assign, unassign or move rooms for one day (owner, 2026-12-15).
   *
   * - assign / move: to `worker_id`, who must be a cleaner (WORKER role --
   *   only workers can Start a room) with a live shift at this hotel that day.
   * - unassign: back to open, any cleaner on shift may take it.
   * - A room already started, waiting for inspection or done today is NOT
   *   changed and comes back in `skipped` with the reason. Each change is a
   *   compare-and-swap on "nobody has started it", so a worker pressing
   *   Start at the same moment either wins (the room is skipped here) or
   *   loses (and is told it is assigned) -- never both.
   * - A room with no row for the day gets one, marked to be cleaned:
   *   assigning a room says it needs doing.
   */
  async assignRooms(
    actor: Actor,
    input: { hotel_id: string; day?: string; rooms: string[]; worker_id?: string | null; action?: 'assign' | 'unassign' },
    source: RoomStatusSource = RoomStatusSource.APP,
    ip?: string
  ) {
    await this.assertManagerOf(actor, input.hotel_id);
    const day = this.assignDay(input.day);
    const action = input.action ?? (input.worker_id ? 'assign' : 'unassign');
    let worker: { id: string; name: string } | null = null;
    if (action === 'assign') {
      if (!input.worker_id) throw new ValidationError('Say who the rooms are for');
      const u = await this.prisma.user.findUnique({ where: { id: input.worker_id }, select: { id: true, role: true, first_name: true, last_name: true } });
      if (!u || u.role !== 'WORKER') throw new ValidationError('Rooms can only be assigned to a cleaner');
      worker = { id: u.id, name: fullName(u) };
      if (!(await this.liveShiftHolders(input.hotel_id, day, [u.id])).has(u.id)) {
        throw new ValidationError(`${worker.name} has no shift at this hotel on ${isoDay(day)}. Put them on the calendar first.`);
      }
    }
    const keys = [...new Set(input.rooms.map((r) => roomKey(r)).filter(Boolean))];
    if (keys.length === 0) throw new ValidationError('Name at least one room');
    const rooms = await this.prisma.hotelRoom.findMany({
      where: { hotel_id: input.hotel_id, active: true, room_key: { in: keys } },
      select: { id: true, number: true, room_key: true },
    });
    const found = new Set(rooms.map((r) => r.room_key));
    const unknown = input.rooms.filter((r) => !found.has(roomKey(r)));
    const now = new Date();
    const target = worker?.id ?? null;

    const result = await this.prisma.$transaction(async (tx) => {
      // Lazily create the day's rows (to be cleaned). skipDuplicates: a row
      // made concurrently by an occupancy save or a Start just stands.
      if (action === 'assign') {
        await tx.roomDay.createMany({
          data: rooms.map((r) => ({ room_id: r.id, hotel_id: input.hotel_id, day, cleaning_status: RoomCleaningStatus.UNCLEAN, occupancy: RoomOccupancy.VACANT, status_changed_at: now })),
          skipDuplicates: true,
        });
      }
      const rows = await tx.roomDay.findMany({
        where: { day, room_id: { in: rooms.map((r) => r.id) } },
        include: { cleaned_by: { select: { first_name: true, last_name: true } } },
      });
      const byRoom = new Map(rows.map((r) => [r.room_id, r]));
      const changed: string[] = [];
      const skipped: Array<{ room: string; reason: string }> = [];
      for (const room of rooms) {
        const row = byRoom.get(room.id);
        if (!row) continue; // unassign of a room with no row: nothing to clear
        if (row.assigned_to_id === target) continue;
        const why = notAssignable(row);
        if (why) {
          skipped.push({ room: room.number, reason: why });
          continue;
        }
        const r = await tx.roomDay.updateMany({
          where: { id: row.id, cleaned_by_id: null, cleaning_status: { notIn: [RoomCleaningStatus.IN_PROGRESS, RoomCleaningStatus.INSPECTION] }, room_log_id: null },
          data: target ? { assigned_to_id: target, assigned_by_id: actor.userId, assigned_at: now } : { assigned_to_id: null, assigned_by_id: actor.userId, assigned_at: now },
        });
        if (r.count === 1) changed.push(room.number);
        else skipped.push({ room: room.number, reason: 'someone started it just now' });
      }
      return { changed, skipped };
    });

    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_ASSIGNMENT', input.hotel_id,
      { action, day: isoDay(day), worker_id: target, rooms: result.changed, skipped: result.skipped.length, source }, ip);
    return { day: isoDay(day), worker, action, assigned: result.changed, skipped: result.skipped, unknown };
  }

  /**
   * Copy one day's room assignments to another (owner: "copy yesterday").
   * Only to cleaners on shift at this hotel on the target day; the rest come
   * back in `skipped` with the reason. Never overwrites a room already
   * assigned or started on the target day.
   */
  async copyAssignments(
    actor: Actor,
    input: { hotel_id: string; from_day: string; to_day?: string },
    source: RoomStatusSource = RoomStatusSource.APP,
    ip?: string
  ) {
    await this.assertManagerOf(actor, input.hotel_id);
    const to = this.assignDay(input.to_day);
    const from = toDayDate(input.from_day);
    if (isoDay(from) === isoDay(to)) throw new ValidationError('Pick a different day to copy from');
    const source0 = await this.prisma.roomDay.findMany({
      where: { hotel_id: input.hotel_id, day: from, assigned_to_id: { not: null }, room: { active: true } },
      select: { assigned_to_id: true, room: { select: { number: true } } },
    });
    const byWorker = new Map<string, string[]>();
    for (const r of source0) byWorker.set(r.assigned_to_id!, [...(byWorker.get(r.assigned_to_id!) ?? []), r.room.number]);
    const live = await this.liveShiftHolders(input.hotel_id, to, [...byWorker.keys()]);
    const assigned: Array<{ worker_id: string; rooms: string[] }> = [];
    const skipped: Array<{ room: string; reason: string }> = [];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...byWorker.keys()] } }, select: { id: true, first_name: true, last_name: true } })).map((u) => [u.id, fullName(u)]));
    for (const [workerId, numbers] of byWorker) {
      if (!live.has(workerId)) {
        for (const n of numbers) skipped.push({ room: n, reason: `${names.get(workerId) ?? 'the cleaner'} has no shift that day` });
        continue;
      }
      // Rooms already assigned on the target day keep their assignee.
      const taken = new Set(
        (await this.prisma.roomDay.findMany({
          where: { hotel_id: input.hotel_id, day: to, assigned_to_id: { not: null }, room: { number: { in: numbers } } },
          select: { room: { select: { number: true } } },
        })).map((r) => r.room.number)
      );
      for (const n of numbers.filter((x) => taken.has(x))) skipped.push({ room: n, reason: 'already assigned that day' });
      const todo = numbers.filter((x) => !taken.has(x));
      if (todo.length === 0) continue;
      const r = await this.assignRooms(actor, { hotel_id: input.hotel_id, day: isoDay(to), rooms: todo, worker_id: workerId, action: 'assign' }, source, ip);
      assigned.push({ worker_id: workerId, rooms: r.assigned });
      skipped.push(...r.skipped);
    }
    return { from_day: isoDay(from), to_day: isoDay(to), assigned, skipped };
  }

  /**
   * Ideal cleaning minutes (owner, 2026-12-15): for named rooms, a floor,
   * every room, and/or the hotel default. Rooms already finished keep the
   * minutes frozen at their finish, so past shifts never change.
   */
  async setRoomMinutes(
    actor: Actor,
    input: { hotel_id: string; minutes: number; rooms?: string[]; floor?: string; all_rooms?: boolean; as_default?: boolean },
    ip?: string
  ) {
    await this.assertManagerOf(actor, input.hotel_id);
    const minutes = input.minutes;
    if (!Number.isInteger(minutes) || minutes < MIN_ROOM_MINUTES || minutes > MAX_ROOM_MINUTES) {
      throw new ValidationError(`Minutes must be a whole number from ${MIN_ROOM_MINUTES} to ${MAX_ROOM_MINUTES}`);
    }
    const picks = (input.rooms?.length ? 1 : 0) + (input.floor ? 1 : 0) + (input.all_rooms ? 1 : 0);
    if (picks > 1) throw new ValidationError('Choose rooms, a floor or all rooms -- one of them');
    if (picks === 0 && !input.as_default) throw new ValidationError('Say which rooms, or set the hotel default');

    let where: Prisma.HotelRoomWhereInput | null = null;
    let unknown: string[] = [];
    if (input.rooms?.length) {
      const keys = input.rooms.map((r) => roomKey(r));
      where = { hotel_id: input.hotel_id, active: true, room_key: { in: keys } };
      const found = new Set((await this.prisma.hotelRoom.findMany({ where, select: { room_key: true } })).map((r) => r.room_key));
      unknown = input.rooms.filter((r) => !found.has(roomKey(r)));
    } else if (input.floor) {
      const floor = await this.prisma.hotelFloor.findFirst({ where: { hotel_id: input.hotel_id, name: { equals: input.floor.trim(), mode: 'insensitive' } } });
      if (!floor) throw new ValidationError(`There is no floor called "${input.floor}"`);
      where = { hotel_id: input.hotel_id, active: true, floor_id: floor.id };
    } else if (input.all_rooms) {
      where = { hotel_id: input.hotel_id, active: true };
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const updated = where ? (await tx.hotelRoom.updateMany({ where, data: { ideal_minutes: minutes } })).count : 0;
      if (input.as_default) await tx.hotel.update({ where: { id: input.hotel_id }, data: { default_room_minutes: minutes } });
      return updated;
    });
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'HOTEL_ROOMS', input.hotel_id,
      { action: 'set_room_minutes', minutes, rooms: result, as_default: !!input.as_default }, ip);
    return { minutes, rooms_updated: result, default_updated: !!input.as_default, unknown };
  }

  // --------------------------------------------------------------- status --

  /**
   * Direct status change.
   *  - Managers: anything except the flow-only states. Moving a room out of
   *    IN_PROGRESS ends that claim; moving it to UNCLEAN (a re-clean) also
   *    clears the finished time, so the board and Start see a fresh room.
   *    The day's RoomLog stays linked: Finish reuses it.
   *  - Workers on shift: "do not disturb" on an unclaimed UNCLEAN room, and
   *    back to UNCLEAN from DND. Nothing else -- in particular they cannot
   *    touch a room someone else is cleaning or one waiting for inspection
   *    (security review M1: DND used to release colleagues' claims and hide
   *    finished rooms from the checker).
   *  - Checkers: CLEAN only through an inspection.
   */
  async setStatus(
    actor: Actor,
    roomId: string,
    input: { status: RoomCleaningStatus; day?: string; note?: string },
    source: RoomStatusSource = RoomStatusSource.APP,
    ip?: string
  ) {
    const room = await this.roomOf(roomId);
    if (FLOW_ONLY.has(input.status)) {
      throw new ValidationError('That status comes from starting or finishing a room, not from setting it');
    }
    const isManager = MANAGER_ROLES.has(actor.role);
    let day: Date;
    if (isManager) {
      await this.assertManagerOf(actor, room.hotel_id);
      day = toDayDate(input.day);
      const offset = daysFromToday(day);
      if (offset < -OCCUPANCY_PAST_DAYS || offset > OCCUPANCY_FUTURE_DAYS) {
        throw new ValidationError('That day is outside the range a status can be set for');
      }
    } else if (actor.role === 'worker') {
      const shift = (await this.onSiteShifts(actor, room.hotel_id))[0];
      if (!shift) throw new ForbiddenError('Check in to your shift at this hotel first');
      day = shift.day;
      if (input.day && input.day !== isoDay(day)) throw new ForbiddenError('You can only change rooms for the shift you are on');
    } else {
      throw new ForbiddenError('Checkers mark rooms clean by checking them');
    }

    const write = async () =>
      this.prisma.$transaction(async (tx) => {
        const current = await tx.roomDay.findUnique({ where: { room_id_day: { room_id: room.id, day } } });
        if (!isManager) {
          const from = current?.cleaning_status ?? null;
          const unclaimed = !current?.cleaned_by_id;
          const ok =
            (input.status === RoomCleaningStatus.DND && from === RoomCleaningStatus.UNCLEAN && unclaimed) ||
            (input.status === RoomCleaningStatus.UNCLEAN && from === RoomCleaningStatus.DND);
          if (!ok) {
            throw new ForbiddenError(
              input.status === RoomCleaningStatus.DND
                ? 'Only a room waiting to be cleaned, that nobody has started, can be marked "do not disturb"'
                : 'Cleaners can only mark a room "do not disturb", or take that back'
            );
          }
        }
        const now = new Date();
        const leavingClaim = current?.cleaning_status === RoomCleaningStatus.IN_PROGRESS;
        const reclean = input.status === RoomCleaningStatus.UNCLEAN;
        const fields = {
          cleaning_status: input.status,
          status_changed_by_id: actor.userId,
          status_changed_at: now,
          ...(leavingClaim || reclean ? { cleaned_by_id: null, cleaning_started_at: null } : {}),
          ...(reclean ? { cleaning_finished_at: null } : {}),
        };
        const row = current
          ? await tx.roomDay.update({ where: { id: current.id }, data: { ...fields, ...(input.note !== undefined ? { note: input.note } : {}) } })
          : await tx.roomDay.create({ data: { room_id: room.id, hotel_id: room.hotel_id, day, ...fields, note: input.note ?? null } });
        await tx.roomStatusEvent.create({
          data: { room_day_id: row.id, from_status: current?.cleaning_status ?? null, to_status: input.status, actor_id: actor.userId, source },
        });
        return { row, from: current?.cleaning_status ?? null };
      });

    let out;
    try {
      out = await write();
    } catch (error) {
      // The row was created by someone else between our read and insert
      // (e.g. an occupancy save): once more, now as an update.
      if (!isUniqueViolation(error)) throw error;
      out = await write();
    }
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_DAY', out.row.id,
      { action: 'set_status', room: room.number, from: out.from, status: input.status, source }, ip);
    return { room_day_id: out.row.id, cleaning_status: out.row.cleaning_status };
  }
}

export const housekeepingService = new HousekeepingService();

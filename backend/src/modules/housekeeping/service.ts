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

/**
 * Room board (ADR-076, owner decision 2026-12-13).
 *
 * The board is a VIEW over a room inventory plus one row per room per Berlin
 * day. It owns occupancy and cleaning status and nothing else: "who cleaned
 * what" stays in RoomLog, written through RoomService.logRoom on Finish, so
 * analytics, reports, the leaderboard, rework and Orla keep a single source
 * and none of them had to change.
 *
 * Scope is re-derived from the actor on every call, never taken from input:
 *  - admin: every hotel;
 *  - manager / regional_manager: their JWT scope;
 *  - worker / checker: only hotels where they hold a live shift that day
 *    (the room picker's rule, rooms/service.ts resolveVisibleHotelIds).
 */

export interface Actor {
  userId: string;
  role: string;
  scope?: UserScope | null;
}

const MANAGER_ROLES = new Set(['admin', 'manager', 'regional_manager']);

// A shift that counts as "on site" for seeing the board and cleaning rooms.
const LIVE_SHIFT = [AssignmentStatus.IN_PROGRESS, AssignmentStatus.COMPLETED];

// Occupancies that mean a room needs cleaning today.
const NEEDS_CLEAN = new Set<RoomOccupancy>([
  RoomOccupancy.DEPARTURE,
  RoomOccupancy.STAYOVER,
  RoomOccupancy.DEPARTURE_ARRIVAL,
]);

// What a worker may set themselves: only "do not disturb" (the guest asked),
// and only back to unclean from it. Everything else is the manager's call or
// comes from cleaning/inspection.
const WORKER_SETTABLE = new Set<RoomCleaningStatus>([RoomCleaningStatus.DND, RoomCleaningStatus.UNCLEAN]);

// Statuses that are only ever produced by the flow itself (Start, Finish,
// inspection), never set directly -- setting them by hand would create a room
// "in progress" with no cleaner or "awaiting inspection" with no log.
const FLOW_ONLY = new Set<RoomCleaningStatus>([RoomCleaningStatus.IN_PROGRESS, RoomCleaningStatus.INSPECTION]);

function toDayDate(day?: string): Date {
  return new Date(`${day ?? todayInCalendarTimezone()}T00:00:00.000Z`);
}

function isoDay(day: Date): string {
  return day.toISOString().slice(0, 10);
}

function fullName(u: { first_name: string | null; last_name: string | null } | null): string {
  return u ? [u.first_name, u.last_name].filter(Boolean).join(' ').trim() : '';
}

export class HousekeepingService extends BaseService {
  constructor(private readonly rooms: RoomService = defaultRoomService) {
    super();
  }

  // ---------------------------------------------------------------- scope --

  /** null = every hotel (admin). */
  private async visibleHotelIds(actor: Actor, day: Date): Promise<string[] | null> {
    if (actor.role === 'admin') return null;
    if (isScopedManagerRole(actor.role)) {
      const scope = actor.scope ?? null;
      if (scope?.type === 'hotel' && scope.hotel_id) return [scope.hotel_id];
      if (scope?.type === 'hotel_group' && scope.hotel_group_id) {
        const hotels = await this.prisma.hotel.findMany({
          where: { hotel_group_id: scope.hotel_group_id },
          select: { id: true },
        });
        return hotels.map((h) => h.id);
      }
      return [];
    }
    if (actor.role === 'worker' || actor.role === 'checker') {
      // The day before too: a night shift dated yesterday is still on site.
      const from = new Date(day);
      from.setUTCDate(from.getUTCDate() - 1);
      const own = await this.prisma.workerAssignment.findMany({
        where: { worker_id: actor.userId, day: { gte: from, lte: day }, status: { in: LIVE_SHIFT } },
        select: { hotel_id: true },
      });
      return [...new Set(own.map((a) => a.hotel_id))];
    }
    return [];
  }

  private async assertManagerOf(actor: Actor, hotelId: string): Promise<void> {
    if (!MANAGER_ROLES.has(actor.role)) throw new ForbiddenError('Only managers can change the room board');
    if (actor.role === 'admin') return;
    if (!(await isHotelInScope(actor.scope ?? null, hotelId))) {
      throw new ForbiddenError('That hotel is not in your scope');
    }
  }

  private async assertCanSee(actor: Actor, hotelId: string, day: Date): Promise<void> {
    const visible = await this.visibleHotelIds(actor, day);
    if (visible !== null && !visible.includes(hotelId)) throw new ForbiddenError('That hotel is not in your scope');
  }

  // ---------------------------------------------------------------- setup --

  async getSetup(actor: Actor, hotelId: string) {
    await this.assertManagerOf(actor, hotelId);
    const floors = await this.prisma.hotelFloor.findMany({
      where: { hotel_id: hotelId },
      orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
      include: { rooms: { orderBy: [{ sort_order: 'asc' }, { number: 'asc' }] } },
    });
    return {
      hotel_id: hotelId,
      floors: floors.map((f) => ({
        id: f.id,
        name: f.name,
        rooms: f.rooms.map((r) => ({ id: r.id, number: r.number, kind: r.kind, active: r.active })),
      })),
    };
  }

  /**
   * Bulk import (paste/CSV). Idempotent: a room whose key exists is moved to
   * the given floor and reactivated, never duplicated. Floors are created on
   * first mention, in the order given.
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
    const byKey = new Map<string, { floor: string; number: string; kind?: RoomKind; order: number }>();
    rows.forEach((r, i) => byKey.set(roomKey(r.number), { ...r, number: r.number.trim(), floor: r.floor.trim(), order: i }));

    const result = await this.prisma.$transaction(async (tx) => {
      const floorIds = new Map<string, string>();
      const floorNames = [...new Set([...byKey.values()].map((r) => r.floor))];
      const existingFloors = await tx.hotelFloor.findMany({ where: { hotel_id: hotelId } });
      let nextOrder = existingFloors.reduce((m, f) => Math.max(m, f.sort_order + 1), 0);
      for (const name of floorNames) {
        const found = existingFloors.find((f) => f.name === name);
        if (found) floorIds.set(name, found.id);
        else {
          const created = await tx.hotelFloor.create({ data: { hotel_id: hotelId, name, sort_order: nextOrder++ } });
          floorIds.set(name, created.id);
        }
      }
      let created = 0;
      let updated = 0;
      for (const [key, r] of byKey) {
        const data = { floor_id: floorIds.get(r.floor)!, number: r.number, kind: r.kind ?? RoomKind.ROOM, active: true, sort_order: r.order };
        const existing = await tx.hotelRoom.findUnique({ where: { hotel_id_room_key: { hotel_id: hotelId, room_key: key } } });
        if (existing) {
          await tx.hotelRoom.update({ where: { id: existing.id }, data });
          updated++;
        } else {
          await tx.hotelRoom.create({ data: { ...data, hotel_id: hotelId, room_key: key } });
          created++;
        }
      }
      return { created, updated, floors: floorNames.length };
    });
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'HOTEL_ROOMS', hotelId, { action: 'import_rooms', ...result }, ip);
    return result;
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
    patch: { number?: string; floor?: string; kind?: RoomKind; active?: boolean },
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
    if (patch.floor !== undefined) {
      const floor = await this.prisma.hotelFloor.upsert({
        where: { hotel_id_name: { hotel_id: room.hotel_id, name: patch.floor.trim() } },
        create: { hotel_id: room.hotel_id, name: patch.floor.trim() },
        update: {},
      });
      data.floor_id = floor.id;
    }
    try {
      const updated = await this.prisma.hotelRoom.update({ where: { id: roomId }, data });
      await this.logAudit(actor.userId, actor.role, 'MODIFY', 'HOTEL_ROOM', roomId, { action: 'update_room' }, ip,
        { number: room.number, active: room.active }, { number: updated.number, active: updated.active });
      return { id: updated.id, number: updated.number, kind: updated.kind, active: updated.active, floor_id: updated.floor_id };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictError('Another room at this hotel already has that number');
      throw error;
    }
  }

  /** "N of M hotels ready": hotels in scope with at least one active room. */
  async readiness(actor: Actor) {
    if (!MANAGER_ROLES.has(actor.role)) throw new ForbiddenError('Only managers can see room setup');
    const visible = await this.visibleHotelIds(actor, toDayDate());
    const hotels = await this.prisma.hotel.findMany({
      where: visible === null ? {} : { id: { in: visible } },
      select: { id: true, name: true, _count: { select: { rooms: { where: { active: true } } } } },
      orderBy: { name: 'asc' },
    });
    const list = hotels.map((h) => ({ id: h.id, name: h.name, rooms: h._count.rooms }));
    return { ready: list.filter((h) => h.rooms > 0).length, total: list.length, hotels: list };
  }

  // ---------------------------------------------------------------- board --

  async board(actor: Actor, query: { hotel_id?: string; day?: string; status?: RoomCleaningStatus }): Promise<BoardDto> {
    const day = toDayDate(query.day);
    const visible = await this.visibleHotelIds(actor, day);
    const hotels = await this.prisma.hotel.findMany({
      where: visible === null ? {} : { id: { in: visible } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });

    let hotelId = query.hotel_id;
    if (hotelId) {
      if (visible !== null && !visible.includes(hotelId)) throw new ForbiddenError('That hotel is not in your scope');
    } else if (hotels.length === 1) {
      // The common case for a cleaner or checker: one hotel today, so open it.
      hotelId = hotels[0]!.id;
    }
    const empty: BoardDto = { hotel: null, day: isoDay(day), hotels, floors: [] };
    if (!hotelId) return empty;
    const hotel = hotels.find((h) => h.id === hotelId) ??
      (await this.prisma.hotel.findUnique({ where: { id: hotelId }, select: { id: true, name: true } }));
    if (!hotel) throw new NotFoundError('Hotel not found');

    const floors = await this.prisma.hotelFloor.findMany({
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
    });

    return {
      hotel,
      day: isoDay(day),
      hotels,
      floors: floors
        .map((f) => {
          const rooms: BoardRoomDto[] = f.rooms.map((r) => {
            const d = r.days[0];
            return {
              room_id: r.id,
              room_day_id: d?.id ?? null,
              number: r.number,
              kind: r.kind,
              // No row yet = nothing has been said about this room today.
              occupancy: d?.occupancy ?? RoomOccupancy.VACANT,
              cleaning_status: d?.cleaning_status ?? RoomCleaningStatus.CLEAN,
              cleaned_by: d?.cleaned_by ? { id: d.cleaned_by.id, name: fullName(d.cleaned_by) } : null,
              cleaning_started_at: d?.cleaning_started_at?.toISOString() ?? null,
              cleaning_finished_at: d?.cleaning_finished_at?.toISOString() ?? null,
              room_log_id: d?.room_log_id ?? null,
              mine: d?.cleaned_by_id === actor.userId,
              note: d?.note ?? null,
            };
          });
          const filtered = query.status ? rooms.filter((r) => r.cleaning_status === query.status) : rooms;
          return {
            id: f.id,
            name: f.name,
            counts: {
              departures: rooms.filter((r) => r.occupancy === RoomOccupancy.DEPARTURE || r.occupancy === RoomOccupancy.DEPARTURE_ARRIVAL).length,
              stayovers: rooms.filter((r) => r.occupancy === RoomOccupancy.STAYOVER).length,
              arrivals: rooms.filter((r) => r.occupancy === RoomOccupancy.ARRIVAL || r.occupancy === RoomOccupancy.DEPARTURE_ARRIVAL).length,
              unclean: rooms.filter((r) => r.cleaning_status === RoomCleaningStatus.UNCLEAN).length,
              inspection: rooms.filter((r) => r.cleaning_status === RoomCleaningStatus.INSPECTION).length,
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
   * A room that needs cleaning (departure / stayover / departure+arrival)
   * becomes UNCLEAN -- unless it is already being cleaned or has been cleaned
   * today, so re-saving the list at 11:00 does not undo the morning's work.
   * VACANT / ARRIVAL / OCCUPIED leave the cleaning status alone.
   */
  async setOccupancy(
    actor: Actor,
    input: { hotel_id: string; day?: string; rooms: Array<{ room: string; occupancy: RoomOccupancy }> },
    source: RoomStatusSource = RoomStatusSource.APP,
    ip?: string
  ) {
    await this.assertManagerOf(actor, input.hotel_id);
    const day = toDayDate(input.day);
    const wanted = new Map(input.rooms.map((r) => [roomKey(r.room), r]));
    const rooms = await this.prisma.hotelRoom.findMany({
      where: { hotel_id: input.hotel_id, active: true, room_key: { in: [...wanted.keys()] } },
    });
    const found = new Set(rooms.map((r) => r.room_key));
    const unknown = input.rooms.filter((r) => !found.has(roomKey(r.room))).map((r) => r.room);
    const now = new Date();

    const changes = await this.prisma.$transaction(async (tx) => {
      let markedUnclean = 0;
      for (const room of rooms) {
        const occupancy = wanted.get(room.room_key)!.occupancy;
        const current = await tx.roomDay.findUnique({ where: { room_id_day: { room_id: room.id, day } } });
        const untouchedToday = !current || (current.cleaning_status === RoomCleaningStatus.CLEAN && !current.room_log_id);
        const toUnclean = NEEDS_CLEAN.has(occupancy) && untouchedToday;
        const row = await tx.roomDay.upsert({
          where: { room_id_day: { room_id: room.id, day } },
          create: {
            room_id: room.id,
            hotel_id: room.hotel_id,
            day,
            occupancy,
            cleaning_status: toUnclean ? RoomCleaningStatus.UNCLEAN : RoomCleaningStatus.CLEAN,
            occupancy_set_by_id: actor.userId,
            occupancy_set_at: now,
            ...(toUnclean ? { status_changed_by_id: actor.userId, status_changed_at: now } : {}),
          },
          update: {
            occupancy,
            occupancy_set_by_id: actor.userId,
            occupancy_set_at: now,
            ...(toUnclean
              ? { cleaning_status: RoomCleaningStatus.UNCLEAN, status_changed_by_id: actor.userId, status_changed_at: now }
              : {}),
          },
        });
        if (toUnclean) {
          markedUnclean++;
          await tx.roomStatusEvent.create({
            data: {
              room_day_id: row.id,
              from_status: current?.cleaning_status ?? null,
              to_status: RoomCleaningStatus.UNCLEAN,
              actor_id: actor.userId,
              source,
            },
          });
        }
      }
      return markedUnclean;
    });

    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_OCCUPANCY', input.hotel_id,
      { action: 'set_occupancy', day: isoDay(day), rooms: rooms.length, unknown: unknown.length, source }, ip);
    return { day: isoDay(day), updated: rooms.length, marked_unclean: changes, unknown };
  }

  // ------------------------------------------------------------- cleaning --

  /**
   * The worker's live shift at this hotel, for Start/Finish. The shift-window
   * rules themselves (checked in, within two hours of check-out) are enforced
   * again by RoomService.logRoom on Finish; this only finds the shift.
   */
  private async liveShift(actor: Actor, hotelId: string, day: Date) {
    const from = new Date(day);
    from.setUTCDate(from.getUTCDate() - 1);
    const shifts = await this.prisma.workerAssignment.findMany({
      where: {
        worker_id: actor.userId,
        hotel_id: hotelId,
        day: { gte: from, lte: day },
        status: { in: LIVE_SHIFT },
        started_at: { not: null },
        rework_of_assignment_id: null,
      },
      orderBy: [{ day: 'desc' }, { started_at: 'desc' }],
      select: { id: true, status: true },
    });
    return shifts.find((s) => s.status === AssignmentStatus.IN_PROGRESS) ?? shifts[0] ?? null;
  }

  private async roomOf(roomId: string) {
    const room = await this.prisma.hotelRoom.findUnique({ where: { id: roomId } });
    if (!room || !room.active) throw new NotFoundError('Room not found');
    return room;
  }

  /**
   * Start = claim. Atomic: the row moves UNCLEAN -> IN_PROGRESS only if
   * nobody holds it, so two cleaners tapping the same room cannot both win;
   * the loser is told who has it (the RoomLog duplicate's message shape).
   */
  async startRoom(actor: Actor, roomId: string, ip?: string) {
    if (actor.role !== 'worker') throw new ForbiddenError('Only cleaners start rooms');
    const room = await this.roomOf(roomId);
    const day = toDayDate();
    if (!(await this.liveShift(actor, room.hotel_id, day))) {
      throw new ValidationError('Check in to your shift at this hotel before starting a room');
    }
    const now = new Date();
    const claimed = await this.prisma.roomDay.updateMany({
      where: { room_id: room.id, day, cleaning_status: RoomCleaningStatus.UNCLEAN, cleaned_by_id: null },
      data: {
        cleaning_status: RoomCleaningStatus.IN_PROGRESS,
        cleaned_by_id: actor.userId,
        cleaning_started_at: now,
        status_changed_by_id: actor.userId,
        status_changed_at: now,
      },
    });
    const row = await this.prisma.roomDay.findUnique({
      where: { room_id_day: { room_id: room.id, day } },
      include: { cleaned_by: { select: { first_name: true, last_name: true } } },
    });
    if (claimed.count === 0) {
      if (row?.cleaning_status === RoomCleaningStatus.IN_PROGRESS && row.cleaned_by_id) {
        if (row.cleaned_by_id === actor.userId) return { room_day_id: row.id, cleaning_status: row.cleaning_status };
        const name = fullName(row.cleaned_by);
        throw new ConflictError(name ? `Room ${room.number} is already being cleaned by ${name}` : `Room ${room.number} is already being cleaned`);
      }
      throw new ConflictError(`Room ${room.number} does not need cleaning right now`);
    }
    await this.prisma.roomStatusEvent.create({
      data: { room_day_id: row!.id, from_status: RoomCleaningStatus.UNCLEAN, to_status: RoomCleaningStatus.IN_PROGRESS, actor_id: actor.userId },
    });
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_DAY', row!.id, { action: 'start_room', room: room.number }, ip);
    return { room_day_id: row!.id, cleaning_status: RoomCleaningStatus.IN_PROGRESS };
  }

  /** Undo a Start (tapped the wrong room): releases the claim. */
  async cancelStart(actor: Actor, roomId: string, ip?: string) {
    const room = await this.roomOf(roomId);
    const day = toDayDate();
    const released = await this.prisma.roomDay.updateMany({
      where: { room_id: room.id, day, cleaning_status: RoomCleaningStatus.IN_PROGRESS, cleaned_by_id: actor.userId },
      data: { cleaning_status: RoomCleaningStatus.UNCLEAN, cleaned_by_id: null, cleaning_started_at: null, status_changed_by_id: actor.userId, status_changed_at: new Date() },
    });
    if (released.count === 0) throw new ConflictError(`You are not cleaning room ${room.number}`);
    const row = await this.prisma.roomDay.findUniqueOrThrow({ where: { room_id_day: { room_id: room.id, day } } });
    await this.prisma.roomStatusEvent.create({
      data: { room_day_id: row.id, from_status: RoomCleaningStatus.IN_PROGRESS, to_status: RoomCleaningStatus.UNCLEAN, actor_id: actor.userId },
    });
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_DAY', row.id, { action: 'cancel_start', room: room.number }, ip);
    return { room_day_id: row.id, cleaning_status: RoomCleaningStatus.UNCLEAN };
  }

  /**
   * Finish: write the RoomLog through the existing logRoom (every guard and
   * the one-log-per-room-per-day block included), then hand the room to the
   * checker (INSPECTION). If logRoom refuses -- shift window passed, someone
   * already typed this room -- the room stays IN_PROGRESS and the reason
   * goes back to the cleaner unchanged.
   */
  async finishRoom(actor: Actor, roomId: string, ip?: string) {
    if (actor.role !== 'worker') throw new ForbiddenError('Only cleaners finish rooms');
    const room = await this.roomOf(roomId);
    const day = toDayDate();
    const row = await this.prisma.roomDay.findUnique({ where: { room_id_day: { room_id: room.id, day } } });
    if (!row || row.cleaning_status !== RoomCleaningStatus.IN_PROGRESS || row.cleaned_by_id !== actor.userId) {
      throw new ConflictError(`Start room ${room.number} before finishing it`);
    }
    const shift = await this.liveShift(actor, room.hotel_id, day);
    if (!shift) throw new ValidationError('Check in to your shift at this hotel before finishing a room');

    const log = await this.rooms.logRoom(shift.id, room.number, actor, ip);

    const now = new Date();
    const moved = await this.prisma.roomDay.updateMany({
      where: { id: row.id, cleaning_status: RoomCleaningStatus.IN_PROGRESS, cleaned_by_id: actor.userId },
      data: {
        cleaning_status: RoomCleaningStatus.INSPECTION,
        cleaning_finished_at: now,
        room_log_id: log.id,
        status_changed_by_id: actor.userId,
        status_changed_at: now,
      },
    });
    if (moved.count === 1) {
      await this.prisma.roomStatusEvent.create({
        data: { room_day_id: row.id, from_status: RoomCleaningStatus.IN_PROGRESS, to_status: RoomCleaningStatus.INSPECTION, actor_id: actor.userId },
      });
    }
    return { room_day_id: row.id, cleaning_status: RoomCleaningStatus.INSPECTION, room_log_id: log.id };
  }

  // --------------------------------------------------------------- status --

  /**
   * Direct status change. Managers: anything except the flow-only states.
   * Workers: DND, and back to UNCLEAN from DND, at a hotel they are on shift
   * at, today only. Checkers set CLEAN only through an inspection.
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
    let day = toDayDate(input.day);
    const current = await this.prisma.roomDay.findUnique({ where: { room_id_day: { room_id: room.id, day } } });

    if (MANAGER_ROLES.has(actor.role)) {
      await this.assertManagerOf(actor, room.hotel_id);
    } else if (actor.role === 'worker') {
      day = toDayDate();
      if (input.day && input.day !== isoDay(day)) throw new ForbiddenError('You can only change today\'s rooms');
      if (!WORKER_SETTABLE.has(input.status)) throw new ForbiddenError('Cleaners can only mark a room "do not disturb"');
      if (input.status === RoomCleaningStatus.UNCLEAN && current?.cleaning_status !== RoomCleaningStatus.DND) {
        throw new ForbiddenError('Only a "do not disturb" room can be put back by a cleaner');
      }
      await this.assertCanSee(actor, room.hotel_id, day);
    } else {
      throw new ForbiddenError('Checkers mark rooms clean by checking them');
    }

    const now = new Date();
    const releasesClaim = current?.cleaning_status === RoomCleaningStatus.IN_PROGRESS;
    const row = await this.prisma.roomDay.upsert({
      where: { room_id_day: { room_id: room.id, day } },
      create: { room_id: room.id, hotel_id: room.hotel_id, day, cleaning_status: input.status, status_changed_by_id: actor.userId, status_changed_at: now, note: input.note ?? null },
      update: {
        cleaning_status: input.status,
        status_changed_by_id: actor.userId,
        status_changed_at: now,
        ...(input.note !== undefined ? { note: input.note } : {}),
        // A manager overriding a room mid-clean ends that claim; leaving the
        // cleaner attached would show them a room they can no longer finish.
        ...(releasesClaim ? { cleaned_by_id: null, cleaning_started_at: null } : {}),
      },
    });
    await this.prisma.roomStatusEvent.create({
      data: { room_day_id: row.id, from_status: current?.cleaning_status ?? null, to_status: input.status, actor_id: actor.userId, source },
    });
    await this.logAudit(actor.userId, actor.role, 'MODIFY', 'ROOM_DAY', row.id, { action: 'set_status', room: room.number, status: input.status, source }, ip);
    return { room_day_id: row.id, cleaning_status: row.cleaning_status };
  }
}

export const housekeepingService = new HousekeepingService();

import { z } from 'zod';
import { RoomCleaningStatus, RoomKind, RoomOccupancy } from '@prisma/client';

// Room board (ADR-076). Every schema is .strict(): no request may carry a
// worker id, role or scope -- identity always comes from req.auth.

// A real calendar date, not just the shape: "2026-13-45" passes a regex,
// becomes Invalid Date and surfaces as a Prisma 500 (security review L2).
const DAY = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'day must be YYYY-MM-DD')
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), 'day is not a real date');
// Same ceiling as rooms/types.ts ROOM_NUMBER_MAX, so a board room can always
// be written into RoomLog.room_number.
const ROOM_NUMBER = z.string().trim().min(1, 'A room number is required').max(32);
const FLOOR_NAME = z.string().trim().min(1, 'A floor name is required').max(60);

export const HotelParamQuerySchema = z.object({ hotel_id: z.string().min(1) });

export const ImportRoomsSchema = z
  .object({
    hotel_id: z.string().min(1),
    // One entry per room. Re-importing an existing room (same key) moves it
    // to the given floor and reactivates it; it never duplicates.
    rooms: z
      .array(
        z
          .object({
            floor: FLOOR_NAME,
            number: ROOM_NUMBER,
            kind: z.nativeEnum(RoomKind).optional(),
          })
          .strict()
      )
      .min(1)
      .max(2000),
  })
  .strict();

export const UpdateHotelRoomSchema = z
  .object({
    number: ROOM_NUMBER.optional(),
    floor: FLOOR_NAME.optional(),
    kind: z.nativeEnum(RoomKind).optional(),
    active: z.boolean().optional(),
    // Ideal cleaning minutes (owner, 2026-12-15); null = use the hotel default.
    ideal_minutes: z.number().int().min(1).max(600).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');

// Assign / unassign / move rooms for one day (owner, 2026-12-15). By room
// NUMBER as people say it; worker by id (the app picks from today's staff).
export const AssignRoomsSchema = z
  .object({
    hotel_id: z.string().min(1),
    day: DAY.optional(),
    rooms: z.array(ROOM_NUMBER).min(1).max(2000),
    worker_id: z.string().min(1).nullable().optional(),
    action: z.enum(['assign', 'unassign']).optional(),
  })
  .strict()
  .refine((v) => v.action !== 'assign' || !!v.worker_id, 'Say who the rooms are for');

export const CopyAssignmentsSchema = z
  .object({ hotel_id: z.string().min(1), from_day: DAY, to_day: DAY.optional() })
  .strict();

export const SetRoomMinutesSchema = z
  .object({
    hotel_id: z.string().min(1),
    minutes: z.number().int().min(1).max(600),
    rooms: z.array(ROOM_NUMBER).min(1).max(2000).optional(),
    floor: FLOOR_NAME.optional(),
    all_rooms: z.boolean().optional(),
    as_default: z.boolean().optional(),
  })
  .strict();

export const BoardQuerySchema = z.object({
  hotel_id: z.string().min(1).optional(),
  day: DAY.optional(),
  status: z.nativeEnum(RoomCleaningStatus).optional(),
});

export const SetOccupancySchema = z
  .object({
    hotel_id: z.string().min(1),
    day: DAY.optional(),
    // By room NUMBER as people say it ("214"), matched on the normalised key.
    // Unknown numbers are reported back, never created.
    rooms: z
      .array(z.object({ room: ROOM_NUMBER, occupancy: z.nativeEnum(RoomOccupancy) }).strict())
      .min(1)
      .max(2000),
  })
  .strict();

export const SetRoomStatusSchema = z
  .object({
    status: z.nativeEnum(RoomCleaningStatus),
    day: DAY.optional(),
    note: z.string().trim().max(200).optional(),
  })
  .strict();

export interface BoardRoomDto {
  room_id: string;
  room_day_id: string | null;
  number: string;
  kind: RoomKind;
  // null = nothing has been said about this room for this day: not "clean",
  // not "vacant". Clients and Orla must be able to tell "unknown" apart.
  occupancy: RoomOccupancy | null;
  cleaning_status: RoomCleaningStatus | null;
  // True when the state comes from a room typed in the old flow (RoomLog with
  // no board row behind it) rather than from the board itself.
  from_typed_log: boolean;
  cleaned_by: { id: string; name: string } | null;
  cleaning_started_at: string | null;
  cleaning_finished_at: string | null;
  room_log_id: string | null;
  mine: boolean;
  note: string | null;
  // The caller's own open rework task for this room, when a checker sent it
  // back to them. Lets the worker app show the rework inside the room screen
  // instead of routing room -> Schedule -> shift -> rework (owner,
  // 2026-12-14). Null for everyone else, and once the rework is submitted.
  rework_assignment_id: string | null;
  // Set only on the checker's "waiting for inspection" board, for a room
  // cleaned on an earlier day and still not inspected (YYYY-MM-DD). See
  // INSPECTION_CARRY_DAYS. Optional so older clients ignore it.
  carried_over_from?: string | null;
  // Room assignment and timing (owner, 2026-12-15).
  // Who the manager reserved this room for today; null = open to anyone.
  assigned_to: { id: string; name: string } | null;
  // False when the assignee has no live shift here today (cancelled, no-show,
  // checked out): the reservation no longer binds and anyone may start it.
  assignee_on_shift: boolean;
  assigned_to_me: boolean;
  // The ideal minutes the worker is shown: frozen at finish once finished,
  // else the room's own, else the hotel default.
  ideal_minutes: number;
  actual_minutes: number | null;
  // Finished in under 25 % of ideal (D10/D23): flagged for the manager, the
  // credit unchanged. Optional so older clients ignore it. See isTooFast().
  too_fast?: boolean;
}

export interface BoardDto {
  hotel: { id: string; name: string } | null;
  day: string;
  // Hotels the caller may open, so a client can offer a switcher.
  hotels: Array<{ id: string; name: string }>;
  // Managers only (empty for workers and checkers): the cleaners who hold a
  // live shift at this hotel on this day -- exactly who assignRooms accepts,
  // so a client's "Assign to" picker never offers a name the server refuses.
  staff?: Array<{ id: string; name: string }>;
  default_room_minutes?: number;
  floors: Array<{
    id: string;
    name: string;
    counts: { departures: number; stayovers: number; arrivals: number; unclean: number; inspection: number; not_set: number };
    rooms: BoardRoomDto[];
  }>;
}

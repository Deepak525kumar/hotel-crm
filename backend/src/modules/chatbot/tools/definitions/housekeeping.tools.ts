import { z } from 'zod';
import { RoomCleaningStatus, RoomOccupancy, RoomStatusSource } from '@prisma/client';
import { isoDate } from '../schema-primitives.js';
import { todayInCalendarTimezone } from '../../../../lib/utils.js';
import { housekeepingService } from '../../../housekeeping/service.js';
import { describeUnresolvedHotel, resolveHotelReference } from '../worker-reference.js';
import { unresolvedOptions } from '../name-match.js';
import { toServiceActor, type ActorContext } from '../actor.js';
import { registerTool, type ChatRole, type CompactResult, type CompressContext } from '../registry.js';
import { reply, t, type ReplyKey } from '../../i18n/replies.js';
import { asRefusal, refuse } from '../tool-errors.js';
import { compactRooms, resolveRoomSpec, type SpecRoom } from '../room-spec.js';
import { APPROVED_2026_12_13_ROOM_BOARD_MANAGER, APPROVED_2026_12_15_ROOM_ASSIGNMENT } from '../approvals.js';
import { formatMinutes } from '../duration.js';
import { applyBreak } from '../../../housekeeping/earned-time.js';

/**
 * ROOM BOARD -- THE MANAGER'S TOOLS (ADR-076, ROOM_BOARD_PLAN step 3).
 *
 * The owner wants a manager to be able to say the day's occupancy to Orla
 * ("departures today 101-110 and 214, stayovers on the 2. OG") instead of
 * tapping a hundred rooms, and to ask "how many are still unclean at East?".
 *
 * Every write goes through the same housekeeping service as the app and the
 * web page, with source ORLA on the audit event, so the rules cannot differ by
 * surface: rooms a person is cleaning or already set by hand are not knocked
 * back to unclean, days outside -7..+60 are refused, and scope is re-checked
 * by `assertManagerOf` on the hotel itself.
 *
 * THE MODEL NEVER DECIDES WHICH ROOMS. It passes the person's words through
 * (`rooms: "101-110, 214"`); `prepare` matches them against the hotel's real
 * room list and rewrites them as the exact rooms, folded for reading. Words
 * that match nothing are refused by name before any confirmation -- a manager
 * who said 115 on a hotel without one must hear that, not see "saved".
 *
 * NOT for workers or checkers: `audience` keeps these out of their manifests,
 * and the permission pairs `rooms:*` (what the route checks) with
 * `staffing:*` (held by exactly the route's three roles), the precedent
 * rooms.team_today set.
 */

const MANAGERS: ReadonlyArray<ChatRole> = ['admin', 'manager', 'regional_manager'];

const OCCUPANCY_WORDS = ['departure', 'stayover', 'arrival', 'departure_arrival', 'occupied', 'vacant'] as const;
type OccupancyWord = (typeof OCCUPANCY_WORDS)[number];
const OCCUPANCY: Record<OccupancyWord, RoomOccupancy> = {
  departure: RoomOccupancy.DEPARTURE,
  stayover: RoomOccupancy.STAYOVER,
  arrival: RoomOccupancy.ARRIVAL,
  departure_arrival: RoomOccupancy.DEPARTURE_ARRIVAL,
  occupied: RoomOccupancy.OCCUPIED,
  vacant: RoomOccupancy.VACANT,
};
// In the turn's language (D24): these words are read back to the manager.
const occupancyLabel = (o: RoomOccupancy): string => t(`housekeeping.occupancy.${o}` as ReplyKey);
const statusLabel = (s: RoomCleaningStatus): string => t(`housekeeping.status.${s}` as ReplyKey);
/** "today", else "on 2026-12-21" / "for 2026-12-21". */
const onDay = (day: string): string => (day === todayInCalendarTimezone() ? t('housekeeping.today') : t('housekeeping.onDay', { day }));
const forDay = (day: string): string => (day === todayInCalendarTimezone() ? t('housekeeping.today') : t('housekeeping.forDay', { day }));
/** At most `max` items, then "and N more". */
const capped = (items: string[], max: number): string =>
  items.length > max ? t('housekeeping.andMore', { list: items.slice(0, max).join(', '), count: items.length - max }) : items.join(', ');

const HOTEL_NAME = z.string().trim().min(2).max(120).optional();
const ROOM_WORDS = z.string().trim().min(1).max(2000);

const Change = z
  .object({ occupancy: z.enum(OCCUPANCY_WORDS), rooms: ROOM_WORDS })
  .strict();

/* ------------------------------------------------------------------ *
 * shared
 * ------------------------------------------------------------------ */

type Resolved = { hotelId: string; name: string; rooms: SpecRoom[] };

async function hotelWithRooms(hotelName: string | undefined, actor: ActorContext): Promise<Resolved | { refused: unknown; options?: string[] }> {
  const hotel = await resolveHotelReference(hotelName, actor);
  if (hotel.status !== 'RESOLVED') {
    return {
      ...refuse(hotel.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'NOT_FOUND', describeUnresolvedHotel(hotel)),
      options: unresolvedOptions(hotel),
    };
  }
  // Scope-checked again by the service (assertManagerOf).
  const setup = await housekeepingService.getSetup(toServiceActor(actor), hotel.hotelId);
  const rooms = setup.floors.flatMap((f) =>
    f.rooms.filter((r) => r.active).map((r) => ({ id: r.id, number: r.number, floor: f.name }))
  );
  if (rooms.length === 0) {
    return refuse('NOT_FOUND', t('housekeeping.setup.noRoomsToSet', { hotel: hotel.name }));
  }
  return { hotelId: hotel.hotelId, name: hotel.name, rooms };
}

const isResolved = (r: Resolved | { refused: unknown }): r is Resolved => !('refused' in r);

/** "departure: 101-110" style changes → exact rooms, or a refusal naming what did not match. */
function resolveChanges(changes: Array<{ occupancy: OccupancyWord; rooms: string }>, hotel: Resolved) {
  const unknown: string[] = [];
  // Later mentions win, as when a person corrects themselves mid-sentence.
  const chosen = new Map<string, { room: SpecRoom; occupancy: OccupancyWord }>();
  for (const change of changes) {
    const { rooms, unknown: miss } = resolveRoomSpec(change.rooms, hotel.rooms);
    unknown.push(...miss);
    for (const room of rooms) chosen.set(room.id, { room, occupancy: change.occupancy });
  }
  return { chosen, unknown };
}

/** Grouped by occupancy, rooms folded for reading -- what the confirmation shows. */
function groupChanges(chosen: Map<string, { room: SpecRoom; occupancy: OccupancyWord }>, hotel: Resolved) {
  return OCCUPANCY_WORDS.map((occupancy) => {
    const rooms = [...chosen.values()].filter((c) => c.occupancy === occupancy).map((c) => c.room);
    return rooms.length ? { occupancy, rooms: compactRooms(rooms, hotel.rooms) } : null;
  }).filter((c): c is { occupancy: OccupancyWord; rooms: string } => c !== null);
}

async function applyChanges(
  args: { hotel_name?: string; day: string; changes: Array<{ occupancy: OccupancyWord; rooms: string }> },
  actor: ActorContext
) {
  const hotel = await hotelWithRooms(args.hotel_name, actor);
  if (!isResolved(hotel)) return hotel;
  const { chosen, unknown } = resolveChanges(args.changes, hotel);
  if (chosen.size === 0) return refuse('NOT_FOUND', t('housekeeping.setup.noneOnList'));
  const result = await housekeepingService.setOccupancy(
    toServiceActor(actor),
    {
      hotel_id: hotel.hotelId,
      day: args.day,
      rooms: [...chosen.values()].map((c) => ({ room: c.room.number, occupancy: OCCUPANCY[c.occupancy] })),
    },
    RoomStatusSource.ORLA
  );
  return { ...result, hotel: hotel.name, day: args.day, unknown: [...unknown, ...result.unknown] };
}

function compressApplied(raw: unknown): CompactResult {
  const refusal = asRefusal(raw);
  if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
  const r = raw as { hotel: string; day: string; updated: number; marked_unclean: number; unknown: string[] };
  const vars = { when: forDay(r.day), hotel: r.hotel, count: r.updated, marked: r.marked_unclean };
  const one = r.updated === 1;
  let summary = r.marked_unclean
    ? t(one ? 'housekeeping.occ.savedMarkedOne' : 'housekeeping.occ.savedMarkedOther', vars)
    : t(one ? 'housekeeping.occ.savedOne' : 'housekeeping.occ.savedOther', vars);
  if (r.unknown.length) summary += ` ${t('housekeeping.occ.notSaved', { rooms: r.unknown.join(', ') })}`;
  return { summary, data: { day: r.day, updated: r.updated, marked_unclean: r.marked_unclean, unknown: r.unknown } };
}

/**
 * The day before, copied exactly onto `day`, with any exceptions on top.
 * Shared by set_occupancy (copy_previous_day) and the merged copy_occupancy.
 * Read-only: works out the rooms the confirmation will show.
 */
async function copyPreviousDay(
  args: { hotel_name?: string; day: string; except?: z.infer<typeof Change>[] },
  actor: ActorContext
): Promise<{ args: { hotel_name: string; day: string; changes: z.infer<typeof Change>[] } } | { refused: unknown; options?: string[] }> {
    const hotel = await hotelWithRooms(args.hotel_name, actor);
    if (!isResolved(hotel)) return hotel as { refused: unknown; options?: string[] };
    const serviceActor = toServiceActor(actor);
    const [before, target] = await Promise.all([
      housekeepingService.board(serviceActor, { hotel_id: hotel.hotelId, day: dayBefore(args.day) }),
      housekeepingService.board(serviceActor, { hotel_id: hotel.hotelId, day: args.day }),
    ]);
    const now = new Map(target.floors.flatMap((f) => f.rooms.map((r) => [r.room_id, r.occupancy] as const)));
    const byId = new Map(hotel.rooms.map((r) => [r.id, r]));
    const chosen = new Map<string, { room: SpecRoom; occupancy: OccupancyWord }>();
    for (const room of before.floors.flatMap((f) => f.rooms)) {
      const spec = byId.get(room.room_id);
      if (!spec || !room.occupancy || now.get(room.room_id) === room.occupancy) continue;
      chosen.set(room.room_id, { room: spec, occupancy: room.occupancy.toLowerCase() as OccupancyWord });
    }
    if (args.except?.length) {
      const { chosen: overrides, unknown } = resolveChanges(args.except, hotel);
      if (unknown.length) {
        return refuse('NOT_FOUND', t('housekeeping.notOnList', { hotel: hotel.name, rooms: unknown.join(', ') }));
      }
      overrides.forEach((v, k) => chosen.set(k, v));
    }
    if (chosen.size === 0) {
      const anything = before.floors.some((f) => f.rooms.some((r) => r.occupancy));
      return refuse(
        anything ? 'ALREADY_DONE' : 'NOT_FOUND',
        t(anything ? 'housekeeping.occ.alreadyMatches' : 'housekeeping.occ.nothingSaved', {
          day: args.day,
          before: dayBefore(args.day),
          hotel: hotel.name,
        })
      );
    }
    return { args: { hotel_name: hotel.name, day: args.day, changes: groupChanges(chosen, hotel) } };
  }

/* ------------------------------------------------------------------ *
 * housekeeping.set_occupancy  (manager, write)
 * ------------------------------------------------------------------ */

const SetOccupancyArgs = z
  .object({
    hotel_name: HOTEL_NAME,
    day: isoDate,
    // The rooms, grouped by status. With copy_previous_day the server fills
    // this from the day before; whatever the model sends then is replaced.
    changes: z.array(Change).min(1).max(12).optional(),
    // Merged from housekeeping.copy_occupancy on 2026-12-14: "same as
    // yesterday" is the same action -- saving a day's occupancy -- with the
    // rooms taken from the day before (owner, 2026-12-13: copied exactly).
    copy_previous_day: z.boolean().optional(),
    // "...except 305 vacant". Applied over the copy.
    except: z.array(Change).max(12).optional(),
  })
  .strict();
type SetOccupancyArgs = z.infer<typeof SetOccupancyArgs>;

export const setOccupancyTool = registerTool<SetOccupancyArgs>({
  name: 'housekeeping.set_occupancy',
  description:
    "Saves a day's room occupancy on the room board -- which rooms are departures, stayovers, arrivals, " +
    'departure_arrival (one guest leaves, another arrives), occupied or vacant -- either from a list or copied ' +
    'from the day before. Use when the manager gives guest statuses for rooms. Examples: ' +
    '"departures today 101-110 and 214, stayovers 2. OG" -> changes=[{occupancy:"departure",rooms:"101-110, 214"},' +
    '{occupancy:"stayover",rooms:"2. OG"}]; "Abreisen morgen 305, 306" -> changes for tomorrow; ' +
    '"same as yesterday" -> copy_previous_day=true; "same as yesterday but 305 vacant" -> copy_previous_day=true, ' +
    'except=[{occupancy:"vacant",rooms:"305"}]; "Belegung wie gestern" -> copy_previous_day=true. Rooms exactly as ' +
    'said (numbers, ranges, or a floor name); day is YYYY-MM-DD. Departures and stayovers become rooms to clean. ' +
    'Not for out of order, do not disturb or clean/unclean -- that is housekeeping.set_room_status.',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,
  audience: MANAGERS,

  interfaceRef: 'IF-HK-SetOccupancy (housekeeping/service.ts setOccupancy(), source ORLA)',
  approvalRef:
    APPROVED_2026_12_13_ROOM_BOARD_MANAGER +
    " Registration note: one hotel-day; rooms matched in code against the hotel's own room list; unknown rooms refused before confirmation.",

  args: SetOccupancyArgs,
  permission: ['rooms:write', 'staffing:write'],
  scopeCheck: 'none',

  prepare: async (args, actor) => {
    if (args.copy_previous_day) return copyPreviousDay(args, actor);
    if (!args.changes?.length) {
      return refuse('NEEDS_INPUT', t('housekeeping.occ.whichRooms'));
    }
    const hotel = await hotelWithRooms(args.hotel_name, actor);
    if (!isResolved(hotel)) return hotel as { refused: unknown; options?: string[] };
    const { chosen, unknown } = resolveChanges(args.changes, hotel);
    if (unknown.length) {
      return refuse('NOT_FOUND', t('housekeeping.occ.notOnListRetry', { hotel: hotel.name, rooms: unknown.join(', ') }));
    }
    return { args: { hotel_name: hotel.name, day: args.day, changes: groupChanges(chosen, hotel) } };
  },

  invoke: async (args, actor) => {
    let changes = args.changes;
    if (args.copy_previous_day || !changes?.length) {
      // Reached only by a direct call that skipped `prepare`: the copied rooms
      // are always worked out, and shown, before the confirmation.
      const prepared = await (args.copy_previous_day ? copyPreviousDay(args, actor) : Promise.resolve(null));
      if (!prepared) return refuse('NOT_FOUND', t('housekeeping.occ.nothingGiven'));
      if ('refused' in prepared) return prepared;
      changes = prepared.args.changes;
    }
    return applyChanges({ hotel_name: args.hotel_name, day: args.day, changes: changes! }, actor);
  },
  compress: compressApplied,
  maxResultTokens: 600,
});

/* ------------------------------------------------------------------ *
 * housekeeping.copy_occupancy  (manager, write)
 * ------------------------------------------------------------------ */

const CopyArgs = z
  .object({
    hotel_name: HOTEL_NAME,
    // The day being FILLED. The source is always the day before it (owner,
    // 2026-12-13: copy exactly), and is deliberately not an argument: a
    // source date the person never said would be stopped by date provenance,
    // and an implicit one cannot be invented.
    day: isoDate,
    // "...except 305 vacant". Applied over the copy.
    except: z.array(Change).max(12).optional(),
    // Filled by `prepare`, never by the model: the exact rooms the copy will
    // write, grouped by status. Whatever the model sends here is replaced.
    changes: z.array(Change).max(12).optional(),
  })
  .strict();
type CopyArgs = z.infer<typeof CopyArgs>;

function dayBefore(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export const copyOccupancyTool = registerTool<CopyArgs>({
  name: 'housekeeping.copy_occupancy',
  // 2026-12-14 (owner tool audit): "same as yesterday" is set_occupancy with
  // copy_previous_day, so the model chooses one tool for saving occupancy.
  mergedInto: 'housekeeping.set_occupancy',
  description:
    "Copy the previous day's room occupancy onto a day on the room board, optionally with exceptions. Use for " +
    '"same as yesterday", "copy yesterday\'s occupancy to today except 305 vacant", "wie gestern, aber 214 ' +
    'Abreise". Give hotel_name, day (YYYY-MM-DD, the day being filled) and except for any rooms that differ, ' +
    'one entry per status with rooms as the manager said them. Values are copied exactly. For a new list of ' +
    'rooms use housekeeping.set_occupancy.',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,
  audience: MANAGERS,

  interfaceRef: 'IF-HK-Board + IF-HK-SetOccupancy (housekeeping/service.ts board() then setOccupancy(), source ORLA)',
  approvalRef:
    APPROVED_2026_12_13_ROOM_BOARD_MANAGER +
    ' Registration note: copies the day before exactly (owner, 2026-12-13); the rooms written are computed and shown before confirmation.',

  args: CopyArgs,
  permission: ['rooms:write', 'staffing:write'],
  scopeCheck: 'none',

  prepare: (args, actor) => copyPreviousDay(args, actor),

  invoke: (args, actor) => {
    if (!args.changes?.length) {
      // Unreachable through the orchestrator, which always prepares first.
      return Promise.resolve(refuse('NOT_FOUND', t('housekeeping.occ.nothingToCopy')));
    }
    return applyChanges({ hotel_name: args.hotel_name, day: args.day, changes: args.changes }, actor);
  },
  compress: compressApplied,
  maxResultTokens: 600,
});

/* ------------------------------------------------------------------ *
 * housekeeping.set_room_status  (manager, write)
 * ------------------------------------------------------------------ */

const STATUS_WORDS = ['out_of_order', 'out_of_service', 'dnd', 'no_service', 'unclean', 'clean'] as const;
type StatusWord = (typeof STATUS_WORDS)[number];
const MAX_STATUS_ROOMS = 50;

const StatusArgs = z
  .object({
    hotel_name: HOTEL_NAME,
    day: isoDate,
    rooms: ROOM_WORDS,
    status: z.enum(STATUS_WORDS),
  })
  .strict();
type StatusArgs = z.infer<typeof StatusArgs>;

export const setRoomStatusTool = registerTool<StatusArgs>({
  name: 'housekeeping.set_room_status',
  description:
    'Set the cleaning status of named rooms on the room board: out_of_order, out_of_service, dnd (do not ' +
    'disturb), no_service, unclean (send back to be cleaned) or clean. Use for "305 is out of order today", ' +
    '"mark 214 and 215 do not disturb", "Zimmer 101 außer Betrieb". Give hotel_name, day (YYYY-MM-DD), rooms as ' +
    'the manager said them, and status. Not for guest occupancy (departures, stayovers) -- that is ' +
    'housekeeping.set_occupancy.',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,
  audience: MANAGERS,

  interfaceRef: 'IF-HK-SetRoomStatus (housekeeping/service.ts setStatus() per room, source ORLA)',
  approvalRef:
    APPROVED_2026_12_13_ROOM_BOARD_MANAGER +
    ` Registration note: at most ${MAX_STATUS_ROOMS} rooms of one hotel-day; never the in-progress or inspection statuses, which only the cleaning flow sets.`,

  args: StatusArgs,
  permission: ['rooms:write', 'staffing:write'],
  scopeCheck: 'none',

  prepare: async (args, actor) => {
    const hotel = await hotelWithRooms(args.hotel_name, actor);
    if (!isResolved(hotel)) return hotel as { refused: unknown; options?: string[] };
    const { rooms, unknown } = resolveRoomSpec(args.rooms, hotel.rooms);
    if (unknown.length) {
      return refuse('NOT_FOUND', t('housekeeping.notOnList', { hotel: hotel.name, rooms: unknown.join(', ') }));
    }
    if (rooms.length === 0) return refuse('NEEDS_INPUT', t('housekeeping.roomStatus.whichRooms'));
    if (rooms.length > MAX_STATUS_ROOMS) {
      return refuse('NEEDS_INPUT', t('housekeeping.roomStatus.tooMany', { count: rooms.length, max: MAX_STATUS_ROOMS }));
    }
    return { args: { hotel_name: hotel.name, day: args.day, rooms: compactRooms(rooms, hotel.rooms), status: args.status } };
  },

  invoke: async (args, actor) => {
    const hotel = await hotelWithRooms(args.hotel_name, actor);
    if (!isResolved(hotel)) return hotel;
    const { rooms } = resolveRoomSpec(args.rooms, hotel.rooms);
    const status = args.status.toUpperCase() as RoomCleaningStatus;
    const done: string[] = [];
    const failed: Array<{ room: string; reason: string }> = [];
    // One room at a time through the same service call the app makes, so a
    // refusal for one room (e.g. a day outside the window) is reported per
    // room instead of failing the rest.
    for (const room of rooms) {
      try {
        await housekeepingService.setStatus(toServiceActor(actor), room.id, { status, day: args.day }, RoomStatusSource.ORLA);
        done.push(room.number);
      } catch (error) {
        failed.push({ room: room.number, reason: error instanceof Error ? error.message : 'refused' });
      }
    }
    return { hotel: hotel.name, day: args.day, status: args.status as StatusWord, done, failed };
  },

  compress: (raw: unknown): CompactResult => {
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const r = raw as { hotel: string; day: string; status: StatusWord; done: string[]; failed: Array<{ room: string; reason: string }> };
    const label = statusLabel(r.status.toUpperCase() as RoomCleaningStatus);
    const parts: string[] = [];
    if (r.done.length) parts.push(t('housekeeping.roomStatus.done', { label, hotel: r.hotel, day: r.day, rooms: r.done.join(', ') }));
    // The reason is the service's own wording (housekeeping/service.ts).
    if (r.failed.length) parts.push(t('housekeeping.notChanged', { list: r.failed.map((f) => `${f.room} (${f.reason})`).join('; ') }));
    return { summary: parts.join(' ') || t('housekeeping.nothingChanged'), data: { done: r.done, failed: r.failed.map((f) => f.room) } };
  },
  maxResultTokens: 600,
});

/* ------------------------------------------------------------------ *
 * housekeeping.board_summary  (manager, read)
 * ------------------------------------------------------------------ */

const SummaryArgs = z
  .object({
    hotel_name: HOTEL_NAME,
    day: isoDate.optional(),
    room: z.string().trim().min(1).max(32).optional(),
    // Only the rooms waiting for a check (D15, 2026-12-20): the manager chip
    // "Rooms waiting for inspection". An input on this tool rather than a new
    // tool, because the board already holds the answer (owner rule,
    // 2026-12-14: extend before adding). rooms_to_check is the checker's.
    focus: z.enum(['inspection']).optional(),
  })
  .strict();
type SummaryArgs = z.infer<typeof SummaryArgs>;

const MAX_LISTED = 40;

export const boardSummaryTool = registerTool<SummaryArgs>({
  name: 'housekeeping.board_summary',
  description:
    'The room board for a day: how many rooms are unclean, being cleaned, waiting for a check or clean, and how many ' +
    'are departures, stayovers and arrivals, per floor; who has which rooms assigned, each cleaner\'s planned load ' +
    '(rooms and ideal minutes), how many they finished and the time earned; which rooms are unassigned -- or, with ' +
    'room, one room\'s state, who it is assigned to, who cleaned it, and how long it took against its ideal time. ' +
    'Use for "how many rooms are still unclean?", "what is left to clean", "who has room 214?", "who cleaned 214?", ' +
    '"how long did 214 take?", "how much work has Ben got today?", "which rooms are unassigned?", "how many hours ' +
    'has Ada earned today?", "wer hat Zimmer 214?", "wie viele Zimmer sind noch schmutzig". For "which rooms are ' +
    'waiting for inspection?" or "welche Zimmer warten auf die Kontrolle?" from a manager -> focus "inspection". ' +
    'Answer it directly: hotel_name only if the manager names a hotel, day (YYYY-MM-DD) only if not today, room ' +
    'for one room. A checker asking what they can check uses housekeeping.rooms_to_check. To ' +
    'CHANGE who has rooms use housekeeping.assign_rooms; for hours over several days use reports.work_summary.',
  tier: 'READ_ONLY',
  confirm: false,
  finalAnswer: true,
  audience: MANAGERS,

  interfaceRef: 'IF-HK-Board (housekeeping/service.ts board())',
  approvalRef:
    APPROVED_2026_12_13_ROOM_BOARD_MANAGER +
    " Registration note: read-only, one hotel-day, within the caller's own hotels. Extended under " +
    APPROVED_2026_12_15_ROOM_ASSIGNMENT,

  args: SummaryArgs,
  permission: ['rooms:read', 'staffing:read'],
  scopeCheck: 'none',

  invoke: async (args, actor) => {
    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') {
      return refuse(hotel.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'NOT_FOUND', describeUnresolvedHotel(hotel));
    }
    const day = args.day ?? todayInCalendarTimezone();
    const board = await housekeepingService.board(toServiceActor(actor), { hotel_id: hotel.hotelId, day });
    return { hotel: hotel.name, day, room: args.room ?? null, focus: args.focus ?? null, floors: board.floors };
  },

  compress: (raw: unknown, ctx?: CompressContext): CompactResult => {
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const r = raw as {
      hotel: string;
      day: string;
      room: string | null;
      focus?: 'inspection' | null;
      floors: Array<{
        name: string;
        counts: { departures: number; stayovers: number; arrivals: number; unclean: number; inspection: number; not_set: number };
        rooms: Array<{
          number: string;
          occupancy: RoomOccupancy | null;
          cleaning_status: RoomCleaningStatus | null;
          cleaned_by: { id: string; name: string } | null;
          cleaning_started_at: string | null;
          cleaning_finished_at: string | null;
          assigned_to?: { id: string; name: string } | null;
          assignee_on_shift?: boolean;
          ideal_minutes?: number;
          actual_minutes?: number | null;
          too_fast?: boolean;
          room_log_id?: string | null;
        }>;
      }>;
    };
    const when = onDay(r.day);
    if (r.floors.length === 0) {
      return { summary: t('housekeeping.board.noRoomList', { hotel: r.hotel }), data: { day: r.day } };
    }

    if (r.room) {
      const key = r.room.trim().toUpperCase();
      const found = r.floors.flatMap((f) => f.rooms.map((room) => ({ ...room, floor: f.name }))).find((x) => x.number.toUpperCase() === key);
      if (!found) return { summary: t('housekeeping.board.roomNotOnList', { room: r.room, hotel: r.hotel }), data: { day: r.day } };
      const status = found.cleaning_status ? statusLabel(found.cleaning_status) : t('housekeeping.status.notSet');
      const occupancy = found.occupancy ? occupancyLabel(found.occupancy) : t('housekeeping.occupancy.notSet');
      // Berlin wall-clock, as everywhere else people read a time (CALENDAR_TIMEZONE);
      // this said "UTC", an hour off for a manager in Germany (review 2026-12-14).
      const berlin = (iso: string) =>
        new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
      const took =
        found.cleaning_started_at && found.cleaning_finished_at
          ? Math.max(1, Math.round((Date.parse(found.cleaning_finished_at) - Date.parse(found.cleaning_started_at)) / 60000))
          : null;
      const who = found.cleaned_by
        ? ` ${t(found.cleaning_status === 'IN_PROGRESS' ? 'housekeeping.board.beingCleanedBy' : 'housekeeping.board.cleanedBy', { name: found.cleaned_by.name })}` +
          (found.cleaning_finished_at
            ? ` ${
                took !== null
                  ? t('housekeeping.board.finishedAtTook', { time: berlin(found.cleaning_finished_at), minutes: took })
                  : t('housekeeping.board.finishedAt', { time: berlin(found.cleaning_finished_at) })
              }.`
            : '.')
        : '';
      const assigned = found.assigned_to
        ? ` ${t(found.assignee_on_shift === false ? 'housekeeping.board.assignedToOffShift' : 'housekeeping.board.assignedTo', { name: found.assigned_to.name })}`
        : found.cleaned_by ? '' : ` ${t('housekeeping.board.notAssigned')}`;
      const timing =
        found.ideal_minutes !== undefined
          ? found.actual_minutes != null
            ? ` ${t('housekeeping.board.tookAgainst', { actual: formatMinutes(found.actual_minutes), ideal: formatMinutes(found.ideal_minutes) })}`
            : ` ${t('housekeeping.board.idealTime', { ideal: formatMinutes(found.ideal_minutes) })}`
          : '';
      // Owner D10/D23 (2026-12-20): accepted and paid, but flagged -- the
      // same flag the manager board shows.
      const fast = found.too_fast ? ` ${t('housekeeping.board.tooFast')}` : '';
      return {
        summary: `${t('housekeeping.board.room', { room: found.number, floor: found.floor, when, hotel: r.hotel, occupancy, status })}${who}${assigned}${timing}${fast}`,
        data: { day: r.day, room: found.number },
      };
    }

    const sum = (k: keyof (typeof r.floors)[number]['counts']) => r.floors.reduce((n, f) => n + f.counts[k], 0);
    const all = r.floors.flatMap((f) => f.rooms);
    if (r.focus === 'inspection') {
      const lang = ctx?.lang ?? 'en';
      const waiting = all.filter((x) => x.cleaning_status === 'INSPECTION').map((x) => x.number);
      const rooms =
        waiting.length > MAX_LISTED
          ? `${waiting.slice(0, MAX_LISTED).join(', ')} ${reply(lang, 'list.more', { count: waiting.length - MAX_LISTED })}`
          : waiting.join(', ');
      return {
        summary: waiting.length
          ? reply(lang, 'board.inspection', { count: waiting.length, hotel: r.hotel, day: r.day, rooms })
          : reply(lang, 'board.inspectionNone', { hotel: r.hotel, day: r.day }),
        data: { day: r.day, inspection: waiting.length },
      };
    }
    const list = (s: RoomCleaningStatus) => capped(all.filter((x) => x.cleaning_status === s).map((x) => x.number), MAX_LISTED);
    const lines = [
      t('housekeeping.board.head', { when, hotel: r.hotel, departures: sum('departures'), stayovers: sum('stayovers'), arrivals: sum('arrivals') }),
      t('housekeeping.board.counts', {
        unclean: sum('unclean'),
        uncleanList: sum('unclean') ? ` (${list('UNCLEAN')})` : '',
        inProgress: all.filter((x) => x.cleaning_status === 'IN_PROGRESS').length,
        inspection: sum('inspection'),
        inspectionList: sum('inspection') ? ` (${list('INSPECTION')})` : '',
        clean: all.filter((x) => x.cleaning_status === 'CLEAN').length,
      }),
    ];
    if (sum('not_set')) lines.push(t('housekeeping.board.noOccupancyCount', { count: sum('not_set'), when }));
    // Who has what (owner, 2026-12-15): each cleaner's assigned load in rooms
    // and ideal minutes, what they finished, and the time that earned them
    // (finished rooms' ideal minutes, +30 min break over 4 h). Rooms finished
    // by someone without an assignment still count toward their earned time.
    const people = new Map<string, { name: string; assigned: number; planned: number; finished: number; earned: number; offShift: boolean }>();
    const person = (p: { id: string; name: string }) => {
      const x = people.get(p.id) ?? { name: p.name, assigned: 0, planned: 0, finished: 0, earned: 0, offShift: false };
      people.set(p.id, x);
      return x;
    };
    for (const room of all) {
      if (room.assigned_to) {
        const x = person(room.assigned_to);
        x.assigned += 1;
        x.planned += room.ideal_minutes ?? 0;
        if (room.assignee_on_shift === false) x.offShift = true;
      }
      if (room.cleaned_by && room.cleaning_finished_at) {
        const x = person(room.cleaned_by);
        x.finished += 1;
        x.earned += room.ideal_minutes ?? 0;
      }
    }
    for (const x of people.values()) {
      const earned = applyBreak(x.earned);
      const bits: string[] = [];
      if (x.assigned) {
        bits.push(t(x.assigned === 1 ? 'housekeeping.board.personAssignedOne' : 'housekeeping.board.personAssignedOther', { count: x.assigned, planned: formatMinutes(x.planned) }));
      }
      bits.push(t('housekeeping.board.personFinished', { count: x.finished }));
      if (x.earned) {
        bits.push(t(earned.break_minutes ? 'housekeeping.board.personEarnedBreak' : 'housekeeping.board.personEarned', { earned: formatMinutes(earned.total) }));
      }
      lines.push(t(x.offShift ? 'housekeeping.board.personOffShift' : 'housekeeping.board.person', { name: x.name, bits: bits.join(', ') }));
    }
    if (people.size) {
      const unassigned = all.filter((x) => !x.assigned_to && x.cleaning_status === 'UNCLEAN' && !x.cleaned_by).map((x) => x.number);
      if (unassigned.length) {
        lines.push(t('housekeeping.board.unassigned', { rooms: capped(unassigned, MAX_LISTED) }));
      }
    }
    const tooFast = all.filter((x) => x.too_fast).map((x) => x.number);
    if (tooFast.length) lines.push(t('housekeeping.board.tooFastList', { rooms: capped(tooFast, MAX_LISTED) }));
    if (r.floors.length > 1) {
      lines.push(...r.floors.map((f) => t('housekeeping.board.floor', { floor: f.name, unclean: f.counts.unclean, inspection: f.counts.inspection })));
    }
    return { summary: lines.join('\n'), data: { day: r.day, unclean: sum('unclean'), inspection: sum('inspection') } };
  },
  maxResultTokens: 900,
});

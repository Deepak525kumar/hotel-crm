import { z } from 'zod';
import { RoomCleaningStatus, RoomStatusSource } from '@prisma/client';
import { isoDate } from '../schema-primitives.js';
import { todayInCalendarTimezone } from '../../../../lib/utils.js';
import { housekeepingService } from '../../../housekeeping/service.js';
import {
  describeUnresolvedHotel,
  refuseUnresolved,
  resolveHotelReference,
  resolveWorkerReference,
} from '../worker-reference.js';
import { unresolvedOptions } from '../name-match.js';
import { toServiceActor, type ActorContext } from '../actor.js';
import { registerTool, type ChatRole, type CompactResult } from '../registry.js';
import { asRefusal, refuse } from '../tool-errors.js';
import { compactRooms, resolveRoomSpec, type SpecRoom } from '../room-spec.js';
import { formatMinutes, parseDurationMinutes } from '../duration.js';
import { APPROVED_2026_12_15_ROOM_ASSIGNMENT } from '../approvals.js';
import { ambientReplyLanguage, t } from '../../i18n/replies.js';
import type { ReplyLanguage } from '../../i18n/reply-language.js';

/** Intl locale per reply language, for a weekday and date said in a sentence. */
const DATE_LOCALE: Record<ReplyLanguage, string> = { en: 'en-GB', de: 'de-DE', fr: 'fr-FR', uk: 'uk-UA', ar: 'ar-u-nu-latn', ur: 'ur-PK' };

/**
 * ROOM ASSIGNMENT AND IDEAL MINUTES -- THE MANAGER'S TOOLS (owner, 2026-12-15).
 *
 * The owner: a manager gives a cleaner specific rooms for the day ("give Ada
 * 101 to 105"), sets how long a room should take ("each room takes half an
 * hour"), and Orla must understand both and get them right.
 *
 * Why two NEW tools (repo rule: extend first). Nothing assigned people to
 * rooms, and nothing set room setup data:
 *  - housekeeping.set_room_status changes a room's STATE (out of order,
 *    clean); putting "who cleans it" there would make one tool do two
 *    unrelated actions and the model pick it for both;
 *  - housekeeping.set_occupancy is guest status for a day;
 *  - assignments.* place a PERSON on the CALENDAR at a hotel, not rooms.
 * Each description says which of those to use instead, with examples.
 *
 * THE MODEL NEVER DECIDES WHICH ROOMS, WHO, OR HOW MANY MINUTES. It passes
 * the manager's words through (`rooms: "101-105"`, `worker_name: "Ada"`,
 * `duration: "half an hour"`); `prepare` resolves them in code against the
 * hotel's real room list and roster (scoped to the actor), refuses anything
 * that does not match, and shows the exact result before the Yes:
 * "Assign 101–105 (5 rooms · 2h 30m) to Ada Beispiel for today?".
 *
 * Every write goes through the same housekeeping service as the app and the
 * web page (source ORLA), so the rules cannot differ by surface: only a
 * cleaner with a live shift that day, never a room already started, scope
 * re-checked by assertManagerOf.
 */

const MANAGERS: ReadonlyArray<ChatRole> = ['admin', 'manager', 'regional_manager'];
const HOTEL_NAME = z.string().trim().min(2).max(120).optional();
const ROOM_WORDS = z.string().trim().min(1).max(2000);
const PERSON = z.string().trim().min(1).max(80);
const MAX_ROOMS = 300;

type HotelRooms = { hotelId: string; name: string; rooms: SpecRoom[]; minutes: Map<string, number | null>; defaultMinutes: number };

async function hotelRooms(hotelName: string | undefined, actor: ActorContext): Promise<HotelRooms | { refused: unknown; options?: string[] }> {
  const hotel = await resolveHotelReference(hotelName, actor);
  if (hotel.status !== 'RESOLVED') {
    return {
      ...refuse(hotel.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : hotel.status === 'NEEDS_NAME' ? 'NEEDS_INPUT' : 'NOT_FOUND', describeUnresolvedHotel(hotel)),
      options: unresolvedOptions(hotel),
    };
  }
  const setup = await housekeepingService.getSetup(toServiceActor(actor), hotel.hotelId);
  const active = setup.floors.flatMap((f) => f.rooms.filter((r) => r.active).map((r) => ({ ...r, floor: f.name })));
  if (active.length === 0) {
    return refuse('NOT_FOUND', t('housekeeping.assign.noRoomList', { hotel: hotel.name }));
  }
  return {
    hotelId: hotel.hotelId,
    name: hotel.name,
    rooms: active.map((r) => ({ id: r.id, number: r.number, floor: r.floor })),
    minutes: new Map(active.map((r) => [r.id, r.ideal_minutes ?? null])),
    defaultMinutes: setup.default_room_minutes,
  };
}
const ok = (r: HotelRooms | { refused: unknown; options?: string[] }): r is HotelRooms => !("refused" in r);

function whenLabel(day: string): string {
  const today = todayInCalendarTimezone();
  if (day === today) return t('housekeeping.today');
  const next = new Date(`${today}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  if (day === next.toISOString().slice(0, 10)) return t('housekeeping.tomorrow');
  // In the turn's language (D24): "Mon 22 Dec" / "Mo., 22. Dez.".
  return new Intl.DateTimeFormat(DATE_LOCALE[ambientReplyLanguage() ?? 'en'], { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Berlin' }).format(new Date(`${day}T12:00:00Z`));
}

function dayBefore(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** "unassigned", "all open rooms", "alle freien" -> every room still open today. */
const OPEN_WORDS = /^(all\s+)?(the\s+)?(unassigned|open|free|remaining|rest)(\s+rooms)?$|^(alle\s+)?(freien|offenen|restlichen)(\s+zimmer)?$/i;

async function resolveWorker(name: string, hotelId: string, actor: ActorContext) {
  const r = await resolveWorkerReference(name, actor, hotelId);
  if (r.status !== 'RESOLVED') {
    const refused = refuseUnresolved(r);
    return r.status === 'AMBIGUOUS' ? { ...refused, options: r.candidates } : refused;
  }
  return { id: r.workerId, name: r.fullName };
}

/* ------------------------------------------------------------------ *
 * housekeeping.assign_rooms  (manager, write)
 * ------------------------------------------------------------------ */

const AssignArgs = z
  .object({
    hotel_name: HOTEL_NAME,
    day: isoDate,
    // assign (default) or unassign. Moving rooms to another cleaner IS
    // assigning them to that cleaner: an untouched room is simply reassigned,
    // so there is no third action for the model to choose between.
    action: z.enum(['assign', 'unassign']).optional(),
    // The cleaner the rooms are for (assign) or taken from (unassign).
    worker_name: PERSON.optional(),
    // As said: "101-105", "214, 215", "2. OG", "unassigned".
    rooms: ROOM_WORDS.optional(),
    // "same rooms as yesterday": copy the day before's assignments onto `day`.
    copy_previous_day: z.boolean().optional(),
    // Filled by `prepare` for the confirmation screen ("5 rooms · 2h 30m to
    // Ada Beispiel today"); whatever the model sends is replaced, and invoke
    // never reads it.
    summary: z.string().max(400).optional(),
  })
  .strict();
type AssignArgs = z.infer<typeof AssignArgs>;

type AssignPlan = {
  hotel_name: string;
  day: string;
  action: 'assign' | 'unassign' | 'copy';
  worker?: { id: string; name: string };
  rooms: string[];
  minutes: number;
};

async function planAssign(args: AssignArgs, actor: ActorContext): Promise<{ plan: AssignPlan; hotel: HotelRooms } | { refused: unknown; options?: string[] }> {
  const hotel = await hotelRooms(args.hotel_name, actor);
  if (!ok(hotel)) return hotel;

  if (args.copy_previous_day) {
    return { plan: { hotel_name: hotel.name, day: args.day, action: 'copy', rooms: [], minutes: 0 }, hotel };
  }

  const action = args.action ?? 'assign';
  if (!args.rooms) return refuse('NEEDS_INPUT', t('housekeeping.assign.whichRooms'));
  const whoName = action === 'assign' ? args.worker_name : undefined;
  if (action === 'assign' && !whoName) return refuse('NEEDS_INPUT', t('housekeeping.assign.who'));

  // Today's board, to know who holds what and which rooms are open.
  const board = await housekeepingService.board(toServiceActor(actor), { hotel_id: hotel.hotelId, day: args.day });
  const boardRooms = board.floors.flatMap((f) => f.rooms);

  let rooms: SpecRoom[];
  if (OPEN_WORDS.test(args.rooms.trim())) {
    const openIds = new Set(
      boardRooms.filter((r) => !r.assigned_to && !r.cleaned_by && (r.cleaning_status === RoomCleaningStatus.UNCLEAN || r.cleaning_status === null)).map((r) => r.room_id)
    );
    rooms = hotel.rooms.filter((r) => openIds.has(r.id));
    if (rooms.length === 0) return refuse('ALREADY_DONE', t('housekeeping.assign.noneOpen', { hotel: hotel.name, when: whenLabel(args.day) }));
  } else {
    const spec = resolveRoomSpec(args.rooms, hotel.rooms);
    if (spec.unknown.length) {
      return refuse('NOT_FOUND', t('housekeeping.notOnList', { hotel: hotel.name, rooms: spec.unknown.join(', ') }));
    }
    rooms = spec.rooms;
  }
  if (rooms.length === 0) return refuse('NEEDS_INPUT', t('housekeeping.assign.whichRoomsShort'));
  if (rooms.length > MAX_ROOMS) return refuse('NEEDS_INPUT', t('housekeeping.assign.tooMany', { count: rooms.length, max: MAX_ROOMS }));

  let worker: { id: string; name: string } | undefined;
  if (whoName) {
    const w = await resolveWorker(whoName, hotel.hotelId, actor);
    if ('refused' in w) return w as { refused: unknown; options?: string[] };
    worker = w;
  }
  if (action === 'unassign') {
    // Unassign from a named cleaner: only rooms they actually hold.
    if (args.worker_name) {
      const from = await resolveWorker(args.worker_name, hotel.hotelId, actor);
      if ('refused' in from) return from as { refused: unknown; options?: string[] };
      const held = new Set(boardRooms.filter((r) => r.assigned_to?.id === from.id).map((r) => r.room_id));
      const notHeld = rooms.filter((r) => !held.has(r.id)).map((r) => r.number);
      if (notHeld.length) {
        return refuse('NOT_FOUND', t('housekeeping.assign.notHeld', { name: from.name, rooms: notHeld.join(', '), when: whenLabel(args.day) }));
      }
      worker = from;
    }
  }
  const minutes = rooms.reduce((n, r) => n + (hotel.minutes.get(r.id) ?? hotel.defaultMinutes), 0);
  return {
    plan: { hotel_name: hotel.name, day: args.day, action, worker, rooms: rooms.map((r) => r.number), minutes },
    hotel,
  };
}

export const assignRoomsTool = registerTool<AssignArgs>({
  name: 'housekeeping.assign_rooms',
  description:
    'Gives specific rooms to one cleaner for a day on the room board, so only they clean them -- or takes rooms ' +
    "off a cleaner, moves rooms between cleaners, or copies the day before's room assignments. Use when a manager " +
    'says give, assign, allocate, hand, take off, remove from, cancel, delete, move, swap rooms for a person ("cancel Ben\'s rooms for tomorrow" -> unassign). Examples: ' +
    '"give Ada rooms 101-105 today" -> worker_name="Ada", rooms="101-105", day=today; ' +
    '"Ben takes the 2. OG tomorrow" -> worker_name="Ben", rooms="2. OG", day=tomorrow; ' +
    '"give the open rooms to Ben" -> rooms="unassigned", worker_name="Ben"; ' +
    '"take 214 off Ben" -> action="unassign", worker_name="Ben", rooms="214"; ' +
    '"move 301 and 302 from Ada to Ben" -> worker_name="Ben", rooms="301, 302" (giving rooms to Ben moves them); ' +
    '"same rooms as yesterday" / "Zimmer wie gestern" -> copy_previous_day=true; ' +
    '"gib Ada die Zimmer 101 bis 105" -> worker_name="Ada", rooms="101 bis 105". ' +
    'Rooms and names exactly as said; day is YYYY-MM-DD. Not for putting someone on the calendar at a hotel ' +
    '(that is the shift tools); not for out of order / clean / do not disturb (housekeeping.set_room_status); ' +
    'not for guest departures and stayovers (housekeeping.set_occupancy); not for how long a room takes ' +
    '(housekeeping.set_room_minutes).',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,
  audience: MANAGERS,

  interfaceRef: 'IF-HK-AssignRooms (housekeeping/service.ts assignRooms() / copyAssignments(), source ORLA)',
  approvalRef:
    APPROVED_2026_12_15_ROOM_ASSIGNMENT +
    ' Registration note: one hotel-day; rooms and people resolved in code against the hotel room list and the actor-scoped roster; at most 300 rooms.',

  args: AssignArgs,
  permission: ['rooms:write', 'staffing:write'],
  scopeCheck: 'none',

  prepare: async (args, actor) => {
    const planned = await planAssign(args, actor);
    if (!('plan' in planned)) return planned;
    const p = planned.plan;
    const when = whenLabel(p.day);
    let preview: string;
    if (p.action === 'copy') preview = t('housekeeping.assign.previewCopy', { before: whenLabel(dayBefore(p.day)), hotel: p.hotel_name, when });
    else {
      const rooms = compactRooms(
        planned.hotel.rooms.filter((r) => p.rooms.includes(r.number)),
        planned.hotel.rooms
      );
      const size = t(p.rooms.length === 1 ? 'housekeeping.assign.sizeOne' : 'housekeeping.assign.sizeOther', { count: p.rooms.length, minutes: formatMinutes(p.minutes) });
      preview =
        p.action === 'unassign'
          ? t('housekeeping.assign.previewUnassign', { rooms, size, name: p.worker?.name ?? t('housekeeping.assign.whoever'), when, hotel: p.hotel_name })
          : t('housekeeping.assign.previewAssign', { rooms, size, name: p.worker!.name, when, hotel: p.hotel_name });
    }
    return {
      args: {
        hotel_name: p.hotel_name,
        day: p.day,
        action: p.action === 'copy' ? undefined : p.action,
        worker_name: p.worker?.name,
        rooms: p.action === 'copy' ? undefined : p.rooms.join(', '),
        copy_previous_day: p.action === 'copy' ? true : undefined,
        summary: preview,
      },
    };
  },

  invoke: async (args, actor) => {
    const planned = await planAssign(args, actor);
    if (!('plan' in planned)) return planned;
    const p = planned.plan;
    const serviceActor = toServiceActor(actor);
    try {
      if (p.action === 'copy') {
        const r = await housekeepingService.copyAssignments(serviceActor, { hotel_id: planned.hotel.hotelId, from_day: dayBefore(p.day), to_day: p.day }, RoomStatusSource.ORLA);
        const names = await Promise.all(
          r.assigned.map(async (a) => ({ rooms: a.rooms, name: (planned.hotel && (await nameOf(a.worker_id))) || t('housekeeping.assign.aCleaner') }))
        );
        return { kind: 'copy', hotel: p.hotel_name, day: p.day, assigned: names, skipped: r.skipped };
      }
      const r = await housekeepingService.assignRooms(
        serviceActor,
        {
          hotel_id: planned.hotel.hotelId,
          day: p.day,
          rooms: p.rooms,
          worker_id: p.action === 'unassign' ? null : p.worker!.id,
          action: p.action === 'unassign' ? 'unassign' : 'assign',
        },
        RoomStatusSource.ORLA
      );
      return { kind: p.action, hotel: p.hotel_name, day: p.day, worker: p.worker?.name ?? null, done: r.assigned, skipped: r.skipped, minutes: p.minutes };
    } catch (error) {
      return refuse('UNAVAILABLE', error instanceof Error ? error.message : t('housekeeping.didNotWork'));
    }
  },

  compress: (raw: unknown): CompactResult => {
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const r = raw as
      | { kind: 'copy'; hotel: string; day: string; assigned: Array<{ name: string; rooms: string[] }>; skipped: Array<{ room: string; reason: string }> }
      | { kind: 'assign' | 'unassign'; hotel: string; day: string; worker: string | null; done: string[]; skipped: Array<{ room: string; reason: string }> };
    const when = whenLabel(r.day);
    const parts: string[] = [];
    const skippedLine = (s: Array<{ room: string; reason: string }>) =>
      // The reason is the service's own wording (housekeeping/service.ts).
      s.length ? t('housekeeping.notChanged', { list: s.map((x) => `${x.room} (${x.reason})`).join('; ') }) : '';
    if (r.kind === 'copy') {
      const given = r.assigned.filter((a) => a.rooms.length);
      parts.push(
        given.length
          ? t('housekeeping.assign.copied', {
              when,
              hotel: r.hotel,
              list: given.map((a) => t('housekeeping.assign.copiedRow', { name: a.name, rooms: a.rooms.join(', ') })).join('; '),
            })
          : t('housekeeping.assign.nothingCopied', { when, hotel: r.hotel })
      );
      parts.push(skippedLine(r.skipped));
      return { summary: parts.filter(Boolean).join(' '), data: { day: r.day, assigned: given.reduce((n, a) => n + a.rooms.length, 0), skipped: r.skipped.length } };
    }
    if (r.done.length) {
      parts.push(
        r.kind === 'unassign'
          ? t('housekeeping.assign.takenOff', { name: r.worker ?? t('housekeeping.assign.theCleaner'), when, hotel: r.hotel, rooms: r.done.join(', ') })
          : t('housekeeping.assign.has', { name: r.worker ?? '', rooms: r.done.join(', '), when, hotel: r.hotel })
      );
    } else if (!r.skipped.length) {
      parts.push(
        r.kind === 'unassign' ? t('housekeeping.assign.notAssignedAnyone') : t('housekeeping.assign.alreadyHad', { name: r.worker ?? '', when })
      );
    }
    parts.push(skippedLine(r.skipped));
    return { summary: parts.filter(Boolean).join(' '), data: { day: r.day, done: r.done, skipped: r.skipped.map((s) => s.room) } };
  },
  maxResultTokens: 500,
});

async function nameOf(userId: string): Promise<string | null> {
  const { getPrisma } = await import('../../../../lib/db.js');
  const u = await getPrisma().user.findUnique({ where: { id: userId }, select: { first_name: true, last_name: true } });
  return u ? `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() : null;
}

/* ------------------------------------------------------------------ *
 * housekeeping.set_room_minutes  (manager, write)
 * ------------------------------------------------------------------ */

const MinutesArgs = z
  .object({
    hotel_name: HOTEL_NAME,
    // As said: "half an hour", "45 min", "1,5 Std". Parsed in code.
    duration: z.string().trim().min(1).max(60),
    rooms: ROOM_WORDS.optional(),
    all_rooms: z.boolean().optional(),
    // The hotel default, used for any room without its own time.
    as_default: z.boolean().optional(),
    // Filled by `prepare` for the confirmation screen; never read by invoke.
    summary: z.string().max(400).optional(),
  })
  .strict();
type MinutesArgs = z.infer<typeof MinutesArgs>;

async function planMinutes(args: MinutesArgs, actor: ActorContext) {
  const minutes = parseDurationMinutes(args.duration);
  if (minutes === null) return refuse('NEEDS_INPUT', t('housekeeping.minutes.howMany', { duration: args.duration }));
  if (minutes < 1 || minutes > 600) return refuse('NEEDS_INPUT', t('housekeeping.minutes.range'));
  if (!args.rooms && !args.all_rooms && !args.as_default) {
    return refuse('NEEDS_INPUT', t('housekeeping.minutes.forWhich'));
  }
  const hotel = await hotelRooms(args.hotel_name, actor);
  if (!ok(hotel)) return hotel;
  let rooms: SpecRoom[] = [];
  if (args.rooms) {
    const spec = resolveRoomSpec(args.rooms, hotel.rooms);
    if (spec.unknown.length) return refuse('NOT_FOUND', t('housekeeping.notOnList', { hotel: hotel.name, rooms: spec.unknown.join(', ') }));
    rooms = spec.rooms;
  } else if (args.all_rooms) {
    rooms = hotel.rooms;
  }
  const changing = rooms.filter((r) => (hotel.minutes.get(r.id) ?? null) !== minutes);
  return { minutes, hotel, rooms, changing };
}

export const setRoomMinutesTool = registerTool<MinutesArgs>({
  name: 'housekeeping.set_room_minutes',
  description:
    'Records how long a room should take to clean (its ideal time in minutes), for named rooms, a floor, every room, ' +
    'or as the hotel default for rooms without their own time. The cleaner sees it, and earned work time is ' +
    'counted from it. Use when a manager says a room takes, needs, should take N minutes, or wants to set, change or update a room\'s cleaning time. Examples: ' +
    '"each room takes half an hour" -> all_rooms=true, duration="half an hour"; ' +
    '"suites 501-504 need 60 minutes" -> rooms="501-504", duration="60 minutes"; ' +
    '"the 2. OG takes 25 min per room" -> rooms="2. OG", duration="25 min"; ' +
    '"default 25 minutes" -> as_default=true, duration="25 minutes"; ' +
    '"Zimmer 214 braucht 40 Minuten" -> rooms="214", duration="40 Minuten"; ' +
    '"jedes Zimmer eine halbe Stunde" -> all_rooms=true, duration="eine halbe Stunde". ' +
    'Pass duration exactly as said. Past shifts never change. Not for questions about how long a room DID take ' +
    '(housekeeping.board_summary with room) or who cleans which room (housekeeping.assign_rooms).',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,
  audience: MANAGERS,

  interfaceRef: 'IF-HK-SetRoomMinutes (housekeeping/service.ts setRoomMinutes())',
  approvalRef:
    APPROVED_2026_12_15_ROOM_ASSIGNMENT +
    ' Registration note: one hotel; duration parsed in code (1..600 min); rooms resolved against the hotel room list.',

  args: MinutesArgs,
  permission: ['rooms:write', 'staffing:write'],
  scopeCheck: 'none',

  prepare: async (args, actor) => {
    const p = await planMinutes(args, actor);
    if ('refused' in p) return p;
    // Whole sentences, one per change, so each language can order its own words.
    const parts: string[] = [];
    if (p.rooms.length) {
      const rooms = p.rooms.length === p.hotel.rooms.length ? t('housekeeping.minutes.allRooms', { count: p.rooms.length }) : compactRooms(p.rooms, p.hotel.rooms);
      const already = p.rooms.length - p.changing.length;
      parts.push(
        t(already > 0 ? 'housekeeping.minutes.previewRoomsSome' : 'housekeeping.minutes.previewRooms', {
          minutes: formatMinutes(p.minutes),
          rooms,
          hotel: p.hotel.name,
          already,
        })
      );
    }
    if (args.as_default) {
      parts.push(t('housekeeping.minutes.previewDefault', { minutes: formatMinutes(p.minutes), hotel: p.hotel.name, was: formatMinutes(p.hotel.defaultMinutes) }));
    }
    parts.push(t('housekeeping.minutes.previewKeep'));
    return {
      args: {
        ...args,
        hotel_name: p.hotel.name,
        rooms: args.rooms ? p.rooms.map((r) => r.number).join(', ') : undefined,
        summary: parts.join(' '),
      },
    };
  },

  invoke: async (args, actor) => {
    const p = await planMinutes(args, actor);
    if ('refused' in p) return p;
    try {
      const r = await housekeepingService.setRoomMinutes(toServiceActor(actor), {
        hotel_id: p.hotel.hotelId,
        minutes: p.minutes,
        rooms: args.rooms ? p.rooms.map((x) => x.number) : undefined,
        all_rooms: !args.rooms && args.all_rooms ? true : undefined,
        as_default: args.as_default,
      });
      return { hotel: p.hotel.name, minutes: p.minutes, rooms: r.rooms_updated, as_default: r.default_updated };
    } catch (error) {
      return refuse('UNAVAILABLE', error instanceof Error ? error.message : t('housekeeping.didNotWork'));
    }
  },

  compress: (raw: unknown): CompactResult => {
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const r = raw as { hotel: string; minutes: number; rooms: number; as_default: boolean };
    const parts: string[] = [];
    if (r.rooms) parts.push(t(r.rooms === 1 ? 'housekeeping.minutes.doneOne' : 'housekeeping.minutes.doneOther', { count: r.rooms, hotel: r.hotel, minutes: formatMinutes(r.minutes) }));
    if (r.as_default) parts.push(t('housekeeping.minutes.default', { hotel: r.hotel, minutes: formatMinutes(r.minutes) }));
    return { summary: parts.join(' ') || t('housekeeping.nothingChanged'), data: { minutes: r.minutes, rooms: r.rooms, as_default: r.as_default } };
  },
  maxResultTokens: 200,
});

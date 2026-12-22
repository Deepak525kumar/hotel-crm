import { z } from 'zod';
import { RoomCleaningStatus, RoomOccupancy, RoomStatusSource } from '@prisma/client';
import { housekeepingService } from '../../../housekeeping/service.js';
import type { BoardRoomDto } from '../../../housekeeping/types.js';
import { toServiceActor, type ActorContext } from '../actor.js';
import { registerTool, type ChatRole, type CompactResult } from '../registry.js';
import { asRefusal, refuse } from '../tool-errors.js';
import { resolveRoomSpec } from '../room-spec.js';
import { APPROVED_2026_12_13_ROOM_BOARD_CHECKER, APPROVED_2026_12_13_ROOM_BOARD_WORKER, APPROVED_2026_12_15_ROOM_ASSIGNMENT } from '../approvals.js';
import { formatMinutes } from '../duration.js';
import { t } from '../../i18n/replies.js';

/**
 * ROOM BOARD -- THE CLEANER'S TOOLS (ADR-076, ROOM_BOARD_PLAN step 4).
 *
 * A housekeeper mid-corridor says "start 214" or "214 fertig" instead of
 * unlocking the phone into the board. Same service calls as the worker app's
 * Start / Finish buttons, so the rules are identical: only on their own
 * checked-in shift, only an unclean room nobody else has claimed, finish only
 * a room they started.
 *
 * THE MODEL NEVER CHOOSES THE HOTEL OR THE ROOM ID. The hotel is the one the
 * worker's own live shift is at (board() derives it from req.auth), and the
 * room number they said is matched against that hotel's real room list here.
 *
 * Worker only: `startRoom`/`finishRoom` refuse any other role, and managers
 * hold rooms:write too -- without `audience` the model would offer these to
 * them (the 2026-12-09 lesson recorded on rooms.log_cleaned).
 */

const WORKER_ONLY: ReadonlyArray<ChatRole> = ['worker'];
const ROOM_NUMBER = z.string().trim().min(1).max(20);

const NEEDS_CLEAN = new Set<RoomOccupancy>([RoomOccupancy.DEPARTURE, RoomOccupancy.DEPARTURE_ARRIVAL, RoomOccupancy.STAYOVER]);

type MyBoard = { hotel: string; rooms: Array<BoardRoomDto & { floor: string }> };

/** The board of the hotel the worker's live shift is at, or a refusal. */
async function myBoard(actor: ActorContext): Promise<MyBoard | ReturnType<typeof refuse>> {
  let board;
  try {
    board = await housekeepingService.board(toServiceActor(actor), {});
  } catch (error) {
    return refuse('OUT_OF_SCOPE', error instanceof Error ? error.message : t('housekeeping.worker.noShift'));
  }
  if (!board.hotel) return refuse('NOT_FOUND', t('housekeeping.worker.checkInFirst'));
  if (board.floors.length === 0) {
    return refuse('NOT_FOUND', t('housekeeping.worker.noRoomListLog', { hotel: board.hotel.name }));
  }
  return { hotel: board.hotel.name, rooms: board.floors.flatMap((f) => f.rooms.map((r) => ({ ...r, floor: f.name }))) };
}

function isBoard(x: MyBoard | ReturnType<typeof refuse>): x is MyBoard {
  return (x as MyBoard).rooms !== undefined;
}

type Refusal = ReturnType<typeof refuse>;
type Found =
  | { kind: 'room'; hotel: string; room: MyBoard['rooms'][number] }
  // The board does not apply at all (no live shift with a board, or the hotel
  // has no room list): the only case where the old typed log may take over.
  | { kind: 'no_board'; refusal: Refusal }
  // The board applies but the words did not name exactly one of its rooms.
  // Never fall back to a typed log here: "0214" or "214-216" would be written
  // as a room of that literal name, dodging the one-log-per-room block and the
  // claim guard (review M1, 2026-12-13).
  | { kind: 'refused'; refusal: Refusal };

/** One room by the number the worker said, on their shift's hotel. */
async function oneRoom(actor: ActorContext, said: string): Promise<Found> {
  const board = await myBoard(actor);
  if (!isBoard(board)) return { kind: 'no_board', refusal: board };
  const { rooms, unknown } = resolveRoomSpec(said, board.rooms.map((r) => ({ id: r.room_id, number: r.number, floor: r.floor })));
  if (unknown.length || rooms.length === 0) return { kind: 'refused', refusal: refuse('NOT_FOUND', t('housekeeping.worker.noSuchRoom', { room: said, hotel: board.hotel })) };
  if (rooms.length > 1) return { kind: 'refused', refusal: refuse('NEEDS_INPUT', t('housekeeping.worker.oneRoom')) };
  return { kind: 'room', hotel: board.hotel, room: board.rooms.find((r) => r.room_id === rooms[0]!.id)! };
}

function startedByMe(r: MyBoard['rooms'][number]): boolean {
  return r.mine && r.cleaning_status === RoomCleaningStatus.IN_PROGRESS;
}

/**
 * For rooms.log_cleaned ("done with 214"), which is unconfirmed. A room this
 * worker started on the board must be FINISHED there -- a bare log would leave
 * it "being cleaned" and out of the checker's queue -- but finishing is the
 * confirmed housekeeping.finish_room, and an unconfirmed tool must not do what
 * the approved confirmed one asks to confirm (reviews SEC-RB4-01 / M3,
 * 2026-12-13). So this returns a pointer to finish_room, nothing is written,
 * and null when the room is not one this worker has in progress on a board.
 * Runs BEFORE log_cleaned's today-only shift lookup, because the board uses
 * the live shift's own day: a night shift's 00:30 "214 fertig" must not be
 * refused as "no shift today" (review M2).
 */
export async function boardFinishPointer(actor: ActorContext, said: string): Promise<Refusal | null> {
  if (actor.role !== 'worker') return null;
  const found = await oneRoom(actor, said);
  if (found.kind !== 'room' || !startedByMe(found.room)) return null;
  return refuse('NEEDS_INPUT', t('housekeeping.worker.finishPointer', { room: found.room.number }));
}

function failure(error: unknown) {
  // The service's own wording ("Room 214 is being cleaned by Ada Beispiel",
  // "Check in to your shift ...") is what the worker needs to hear.
  return refuse('UNAVAILABLE', error instanceof Error ? error.message : t('housekeeping.didNotWork'));
}

/* ------------------------------------------------------------------ *
 * housekeeping.my_rooms_today  (worker, read)
 * ------------------------------------------------------------------ */

const MyRoomsArgs = z.object({}).strict();
type MyRoomsArgs = z.infer<typeof MyRoomsArgs>;
const MAX_NEXT = 10;

export const myRoomsTodayTool = registerTool<MyRoomsArgs>({
  name: 'housekeeping.my_rooms_today',
  description:
    'Lists, from the room board of the hotel where the cleaner is on shift, the rooms the manager assigned to them ' +
    'with how long each should take, the rooms they are cleaning now, the rooms they finished today (with the time ' +
    'taken against the ideal time), rooms a checker sent back to them for rework, and which open rooms still need ' +
    'cleaning (departures first). Use for "which rooms are mine?", "which rooms are left?", "what should I clean ' +
    'next?", "how long should my rooms take?", "do I have rework?", "welche Zimmer habe ich heute?", "welche Zimmer sind ' +
    'noch frei?". No arguments. It shows times only for the cleaner\'s own rooms; it does not look up a ' +
    'colleague\'s room. For hours worked or earned use attendance.my_hours.',
  tier: 'READ_ONLY',
  confirm: false,
  finalAnswer: true,
  audience: WORKER_ONLY,

  interfaceRef: 'IF-HK-Board (housekeeping/service.ts board(), on-site scope)',
  approvalRef: APPROVED_2026_12_13_ROOM_BOARD_WORKER + ' Extended under ' + APPROVED_2026_12_15_ROOM_ASSIGNMENT,

  args: MyRoomsArgs,
  permission: 'rooms:read',
  scopeCheck: 'self',

  invoke: async (_args, actor) => {
    const board = await myBoard(actor);
    if (!isBoard(board)) return board;
    const mine = board.rooms.filter((r) => r.mine);
    const cleaning = mine.filter((r) => r.cleaning_status === RoomCleaningStatus.IN_PROGRESS).map((r) => r.number);
    // Sent back by a checker (2026-12-14 review): the server names my open
    // rework task. It used to be listed as "finished", which told the
    // cleaner the opposite of the truth. Rework is done in the app's room
    // screen (photo + Done); Orla does not complete it (see self-care.tools.ts).
    const rework = board.rooms.filter((r) => r.rework_assignment_id).map((r) => r.number);
    const finished = mine
      .filter((r) => r.cleaning_status !== RoomCleaningStatus.IN_PROGRESS && !r.rework_assignment_id)
      .map((r) => r.number);
    // Assigned to me and not started yet (owner, 2026-12-15): these come
    // first. Rooms reserved for a colleague still on shift are never offered
    // as "next" -- the app would refuse the Start.
    const assigned = board.rooms
      .filter((r) => r.assigned_to_me && r.cleaning_status === RoomCleaningStatus.UNCLEAN && !r.cleaned_by)
      .map((r) => ({ number: r.number, minutes: r.ideal_minutes }));
    const timing = mine
      .filter((r) => r.actual_minutes != null && r.cleaning_status !== RoomCleaningStatus.IN_PROGRESS)
      .map((r) => ({ number: r.number, actual: r.actual_minutes!, ideal: r.ideal_minutes }));
    const open = board.rooms.filter(
      (r) =>
        r.cleaning_status === RoomCleaningStatus.UNCLEAN &&
        !r.cleaned_by &&
        !(r.assigned_to && r.assignee_on_shift) &&
        r.occupancy !== null &&
        NEEDS_CLEAN.has(r.occupancy)
    );
    // Departures (full clean) before stayovers, as on the app's board.
    open.sort((a, b) => Number(a.occupancy === RoomOccupancy.STAYOVER) - Number(b.occupancy === RoomOccupancy.STAYOVER));
    return {
      hotel: board.hotel,
      cleaning,
      finished,
      rework,
      open_count: open.length,
      next: open.slice(0, MAX_NEXT).map((r) => ({ number: r.number, stayover: r.occupancy === RoomOccupancy.STAYOVER })),
      assigned,
      timing,
    };
  },

  compress: (raw: unknown): CompactResult => {
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const r = raw as {
      hotel: string;
      cleaning: string[];
      finished: string[];
      rework?: string[];
      open_count: number;
      next: Array<{ number: string; stayover: boolean }>;
      assigned?: Array<{ number: string; minutes: number }>;
      timing?: Array<{ number: string; actual: number; ideal: number }>;
    };
    const parts: string[] = [];
    if (r.assigned?.length) {
      const total = r.assigned.reduce((n, a) => n + a.minutes, 0);
      parts.push(
        t('housekeeping.myRooms.assigned', {
          rooms: r.assigned.map((a) => t('housekeeping.myRooms.roomMinutes', { room: a.number, minutes: formatMinutes(a.minutes) })).join(', '),
          total: formatMinutes(total),
        })
      );
    }
    if (r.rework?.length) parts.push(t('housekeeping.myRooms.rework', { rooms: r.rework.join(', ') }));
    if (r.cleaning.length) parts.push(t('housekeeping.myRooms.cleaning', { rooms: r.cleaning.join(', ') }));
    if (r.finished.length) {
      const timing = new Map((r.timing ?? []).map((x) => [x.number, x]));
      const rooms = r.finished.map((n) => {
        const x = timing.get(n);
        return x ? t('housekeeping.myRooms.finishedTiming', { room: n, actual: formatMinutes(x.actual), ideal: formatMinutes(x.ideal) }) : n;
      });
      parts.push(t('housekeeping.myRooms.finished', { rooms: rooms.join(', ') }));
    }
    if (r.open_count === 0) parts.push(t('housekeeping.myRooms.noneOpen', { hotel: r.hotel }));
    else {
      const shown = r.next.map((n) => (n.stayover ? t('housekeeping.myRooms.stayover', { room: n.number }) : n.number)).join(', ');
      const rooms = r.open_count > r.next.length ? t('housekeeping.andMore', { list: shown, count: r.open_count - r.next.length }) : shown;
      parts.push(t(r.assigned?.length ? 'housekeeping.myRooms.openAnyone' : 'housekeeping.myRooms.stillToClean', { hotel: r.hotel, rooms }));
    }
    return {
      summary: parts.join(' '),
      data: { cleaning: r.cleaning, finished: r.finished, rework: r.rework ?? [], open_count: r.open_count, assigned: (r.assigned ?? []).map((a) => a.number) },
    };
  },
  maxResultTokens: 400,
});

/* ------------------------------------------------------------------ *
 * housekeeping.start_room / finish_room  (worker, write)
 * ------------------------------------------------------------------ */

const RoomArgs = z.object({ room_number: ROOM_NUMBER }).strict();
type RoomArgs = z.infer<typeof RoomArgs>;

/**
 * START, OR STOP, ONE ROOM. Extended 2026-12-14 (owner tool audit): the app
 * has a Cancel button for a room started by mistake and Orla had nothing for
 * it. Extended here rather than added beside it, by the rule in the repo
 * CLAUDE.md: stopping is the undo of starting, on the same room, for the same
 * cleaner, and a second tool would compete for "214".
 */
const StartArgs = z
  .object({
    room_number: ROOM_NUMBER,
    /** True to stop: release a room this cleaner started by mistake. */
    stop: z.boolean().optional(),
  })
  .strict();
type StartArgs = z.infer<typeof StartArgs>;

export const startRoomTool = registerTool<StartArgs>({
  name: 'housekeeping.start_room',
  description:
    'Marks one room on the room board as started (this cleaner claims it), or stops one started by mistake so it is ' +
    'free again. Use when a cleaner begins a room, or says they started the wrong one. Examples: ' +
    '"start 214" -> room_number="214"; "I am starting room 12"; "fange mit 214 an"; ' +
    '"I started 214 by mistake" -> room_number="214", stop=true; "stop 305" -> stop=true; ' +
    '"214 doch nicht" -> stop=true. One room per call. When the room is DONE use housekeeping.finish_room.',
  // Unconfirmed: a cleaner starts dozens of rooms a shift, and the start is
  // undone by cancelling it (app button), which releases the claim untouched.
  tier: 'LOW_RISK_WRITE',
  confirm: false,
  audience: WORKER_ONLY,

  interfaceRef: 'IF-HK-StartRoom (housekeeping/service.ts startRoom(), cancelStart() for stop)',
  approvalRef:
    APPROVED_2026_12_13_ROOM_BOARD_WORKER +
    ' Extended by owner approval 2026-12-14 (tool audit): stop=true releases a room the caller started by mistake.',

  args: StartArgs,
  permission: 'rooms:write',
  scopeCheck: 'self',

  invoke: async (args, actor) => {
    const found = await oneRoom(actor, args.room_number);
    if (found.kind !== 'room') return found.refusal;
    try {
      if (args.stop) {
        // The service releases only the caller's OWN claim, and refuses
        // otherwise ("You are not cleaning room 214").
        await housekeepingService.cancelStart(toServiceActor(actor), found.room.room_id, undefined, RoomStatusSource.ORLA);
        return { stopped: found.room.number };
      }
      await housekeepingService.startRoom(toServiceActor(actor), found.room.room_id, undefined, RoomStatusSource.ORLA);
      return { started: found.room.number };
    } catch (error) {
      return failure(error);
    }
  },


  compress: (raw: unknown): CompactResult => {
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const r = raw as { started?: string; stopped?: string };
    if (r.stopped) return { summary: t('housekeeping.start.free', { room: r.stopped }), data: { room: r.stopped, stopped: true } };
    return { summary: t('housekeeping.start.started', { room: r.started ?? '' }), data: { room: r.started } };
  },
  maxResultTokens: 60,
});

export const finishRoomTool = registerTool<RoomArgs>({
  name: 'housekeeping.finish_room',
  description:
    'Marks a room the cleaner started on the room board as finished; it then waits for a check. Use for ' +
    '"finish room 214", "Zimmer 214 abschließen". One room per call.',
  // Confirmed: finishing writes the room log the checker and the pay-relevant
  // counts read, and moves the room to inspection.
  tier: 'LOW_RISK_WRITE',
  confirm: true,
  audience: WORKER_ONLY,

  interfaceRef: 'IF-HK-FinishRoom (housekeeping/service.ts finishRoom())',
  approvalRef: APPROVED_2026_12_13_ROOM_BOARD_WORKER,

  args: RoomArgs,
  permission: 'rooms:write',
  scopeCheck: 'self',

  invoke: async (args, actor) => {
    const found = await oneRoom(actor, args.room_number);
    if (found.kind === 'refused') return found.refusal;
    if (found.kind === 'no_board') {
      // Hotel not on the board (or no live board shift): the model routes
      // "done with 214" here as well as to rooms.log_cleaned, so give that
      // tool's answer. Dynamic import: daily-operations imports this file.
      const { logRoomCleaned } = await import('./daily-operations.tools.js');
      const logged = (await logRoomCleaned.invoke(args, actor)) as { room?: string } | null;
      return logged && 'room' in logged && logged.room ? { finished: logged.room, typed: true } : logged;
    }
    const r = found.room;
    if (!startedByMe(r)) {
      if (r.cleaning_status === RoomCleaningStatus.IN_PROGRESS && r.cleaned_by) {
        return refuse('UNAVAILABLE', t('housekeeping.finish.otherCleaning', { room: r.number, name: r.cleaned_by.name }));
      }
      return refuse('NEEDS_INPUT', t('housekeeping.finish.startFirst', { room: r.number }));
    }
    try {
      await housekeepingService.finishRoom(toServiceActor(actor), r.room_id, undefined, RoomStatusSource.ORLA);
      return { finished: r.number };
    } catch (error) {
      return failure(error);
    }
  },


  compress: (raw: unknown): CompactResult => {
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const r = raw as { finished?: string; typed?: boolean } | null;
    if (!r?.finished) return { summary: t('housekeeping.nothingRecorded'), data: null };
    if (r.typed) return { summary: t('housekeeping.roomLogged', { room: r.finished }), data: { room: r.finished } };
    return { summary: t('housekeeping.finish.done', { room: r.finished }), data: { room: r.finished } };
  },
  maxResultTokens: 60,
});

/* ------------------------------------------------------------------ *
 * housekeeping.rooms_to_check  (checker, read) -- step 5
 * ------------------------------------------------------------------ */

const ToCheckArgs = z.object({}).strict();
type ToCheckArgs = z.infer<typeof ToCheckArgs>;
const MAX_TO_CHECK = 25;

export const roomsToCheckTool = registerTool<ToCheckArgs>({
  name: 'housekeeping.rooms_to_check',
  description:
    'Lists the rooms waiting for a quality check on the room board of the hotel where the checker is on shift, ' +
    'with who cleaned each and when it was finished, oldest first. Use for "which rooms can I check?", ' +
    '"what is waiting for inspection?", "welche Zimmer kann ich prüfen?". No arguments.',
  tier: 'READ_ONLY',
  confirm: false,
  finalAnswer: true,
  // Checker only, by `audience`. quality:write (held by CHECKER and ADMIN,
  // never WORKER or MANAGER) additionally keeps it out of workers' and
  // managers' manifests; an admin would be refused by board() anyway, which
  // gives on-site scope only to workers and checkers. (Corrected 2026-12-13:
  // this comment first claimed CHECKER alone held quality:write.)
  audience: ['checker'],

  interfaceRef: 'IF-HK-Board (housekeeping/service.ts board(), status INSPECTION, on-site scope)',
  approvalRef: APPROVED_2026_12_13_ROOM_BOARD_CHECKER,

  args: ToCheckArgs,
  permission: ['rooms:read', 'quality:write'],
  scopeCheck: 'self',

  invoke: async (_args, actor) => {
    let board;
    try {
      board = await housekeepingService.board(toServiceActor(actor), { status: RoomCleaningStatus.INSPECTION });
    } catch (error) {
      return refuse('OUT_OF_SCOPE', error instanceof Error ? error.message : t('housekeeping.worker.noShift'));
    }
    if (!board.hotel) return refuse('NOT_FOUND', t('housekeeping.worker.checkInFirst'));
    if (board.floors.length === 0) return refuse('NOT_FOUND', t('housekeeping.board.noRoomList', { hotel: board.hotel.name }));
    // The status filter is applied again here rather than trusted: the
    // answer must only ever name rooms that are actually waiting.
    const waiting = board.floors
      .flatMap((f) => f.rooms)
      .filter((r) => r.cleaning_status === RoomCleaningStatus.INSPECTION)
      .sort((a, b) => String(a.cleaning_finished_at ?? '').localeCompare(String(b.cleaning_finished_at ?? '')))
      .map((r) => ({ number: r.number, by: r.cleaned_by?.name ?? null, at: r.cleaning_finished_at }));
    return { hotel: board.hotel.name, count: waiting.length, rooms: waiting.slice(0, MAX_TO_CHECK) };
  },

  compress: (raw: unknown): CompactResult => {
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const r = raw as { hotel: string; count: number; rooms: Array<{ number: string; by: string | null; at: string | null }> };
    if (r.count === 0) return { summary: t('housekeeping.check.none', { hotel: r.hotel }), data: { count: 0 } };
    const time = (iso: string | null) =>
      iso ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : null;
    const list = r.rooms
      .map((x) => [x.number, x.by && t('housekeeping.check.by', { name: x.by }), x.at && t('housekeeping.check.at', { time: time(x.at)! })].filter(Boolean).join(' '))
      .join('; ');
    const rooms = r.count > r.rooms.length ? t('housekeeping.andMore', { list, count: r.count - r.rooms.length }) : list;
    return { summary: t('housekeeping.check.list', { hotel: r.hotel, count: r.count, rooms }), data: { count: r.count } };
  },
  maxResultTokens: 400,
});

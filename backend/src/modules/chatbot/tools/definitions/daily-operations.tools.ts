import { z } from 'zod';
import { isoDate } from '../schema-primitives.js';
import { assignmentService } from '../../../assignments/service.js';
import { attendanceService } from '../../../attendance/service.js';
import { roomService } from '../../../rooms/service.js';
import { boardFinishPointer } from './housekeeping-worker.tools.js';
import { toServiceActor } from '../actor.js';
import { APPROVED_2026_09_09 } from '../approvals.js';
import { registerTool, type CompactResult, SHIFT_STAFF } from '../registry.js';
import { asRefusal, refuse } from '../tool-errors.js';
import { CALENDAR_TIMEZONE } from '../../../../lib/utils.js';
import type { ActorContext } from '../actor.js';
import { t } from '../../i18n/replies.js';

/**
 * THE WORKER'S OWN SHIFT — clocking in and out, and logging the rooms they
 * cleaned.
 *
 * WHY THESE, AND WHY IN THEIR OWN FILE. The thirteen tools approved on
 * 2026-09-08 answered questions and let a MANAGER plan a week. They did not
 * cover the things a worker does on every single shift: starting it, finishing
 * it, and recording the work. A worker could ask the assistant what their
 * shift was, but not tell it they had begun.
 *
 * That population is also the one a conversational interface serves best. A
 * housekeeper mid-shift has a phone in one hand and a trolley in the other,
 * often works in a second language, and is the least likely person on the
 * platform to navigate a form. `self-service.tools.ts` had also passed 1,500
 * lines and produced two append-on-append merge conflicts that silently
 * corrupted the file; a second file is the boring fix for both problems.
 *
 * NO IDENTIFIER IS EVER AN ARGUMENT HERE, and that is a stronger claim than
 * FORBIDDEN_ARG_KEYS makes on its own. `assignment_id` is not on that list --
 * it is not an authorization input in the way `worker_id` is -- but a model
 * emitting one would still be guessing at which shift a person meant. So the
 * shift is RESOLVED from the actor's own roster instead: `resolveMyShift()`
 * asks the owning service for the caller's assignments and picks out the one
 * for the day in question. A person says "I'm starting"; the platform decides
 * what that refers to.
 *
 * EVERY ONE OF THESE IS SELF-SCOPED BY IDENTITY IN THE OWNING SERVICE, not by
 * the tool and not by the model:
 *   - `checkIn()` refuses any assignment whose `worker_id` is not the caller.
 *   - `logRoom()` applies the same rule to EVERY role including admin, because
 *     an admin logging rooms as a worker would falsify that worker's own
 *     accountability record.
 *   - `update()` on attendance routes a self-scoped caller to a branch that
 *     may set only `check_out_at` and `notes`, on their own row.
 *
 * THE GEOFENCE IS NOT BYPASSED BY GOING THROUGH THE ASSISTANT, which was the
 * first thing worth checking before building any of this. `checkIn()` decides
 * whether location is required from the HOTEL'S configuration, never from
 * whether the client happened to send coordinates -- so a check-in carrying no
 * coordinates at a geofenced hotel is REFUSED, not quietly allowed. A chatbot
 * has no GPS, so at those hotels these tools correctly cannot clock anyone in,
 * and the refusal is surfaced as a plain instruction to use the app rather
 * than as a failed turn.
 */

/** What the owning service returns for one assignment, narrowed to what is used. */
interface ShiftLike {
  id: string;
  day?: string;
  status?: string;
  hotel_id?: string;
  hotel?: { name?: string } | null;
}

type ShiftResolution =
  | { status: 'RESOLVED'; shift: ShiftLike }
  | { status: 'NONE'; day: string }
  | { status: 'AMBIGUOUS'; day: string; count: number };

/**
 * Today, in the platform's OWN calendar timezone -- not UTC.
 *
 * THIS WAS A DEFECT. The first version sliced `toISOString()`, which is UTC,
 * and the platform's calendar day is Europe/Berlin. At 00:30 Berlin on the
 * 9th it is still 22:30 UTC on the 8th, so every tool here resolved
 * YESTERDAY's shift: a night-shift worker clocking in just after midnight
 * would have been checked in against the wrong day, and their rooms logged
 * against it, with no error anywhere -- a plausible wrong answer.
 *
 * That population is exactly who these tools were built for. `utils.ts`
 * already had `todayInCalendarTimezone()` for precisely this reason; the
 * duplicate here repeated the shape without the lesson, the same way the date
 * regex did.
 *
 * Equivalent to `todayInCalendarTimezone()` for the current instant; that
 * helper takes no clock, which is why this formats directly.
 */
export function todayIso(now: Date = new Date()): string {
  // Takes an explicit instant so the timezone behaviour is TESTABLE at a
  // fixed moment. Comparing today's value against another helper only
  // detects the defect during the two hours a day when UTC and Berlin
  // actually differ -- a test that passes 22 hours out of 24 is not a guard.
  return new Intl.DateTimeFormat('en-CA', { timeZone: CALENDAR_TIMEZONE }).format(now);
}

/**
 * The caller's own shift for a day, resolved rather than named.
 *
 * Returns a RESULT rather than throwing for the two ordinary outcomes -- no
 * shift, or more than one -- because both are things a person can act on
 * ("you're not scheduled today") and an exception would turn them into a
 * failed turn carrying no useful guidance.
 *
 * AMBIGUITY IS REFUSED, NOT GUESSED. Two assignments on one day is rare but
 * real (a split shift, or a rework assignment alongside the original), and
 * picking one would clock somebody into a shift they did not mean. The refusal
 * names the count so the person knows why.
 */
export async function resolveMyShift(
  actor: ActorContext,
  day: string
): Promise<ShiftResolution> {
  const serviceActor = toServiceActor(actor);

  // The service narrows to the caller's own rows for any self-scoped role --
  // this tool never passes a worker id, and could not: it is a forbidden key.
  //
  // FILTERED SERVER-SIDE, on `from`/`to`. The first version fetched one page
  // of 50 and filtered by day in memory, which was a latent inability to
  // clock in: `list` orders by `confirmed_at desc`, so a worker confirmed for
  // a month of shifts would push today's -- confirmed weeks ago -- past the
  // 50-row window. They would be told "you have no shift scheduled today" and
  // could not start work, with nothing wrong anywhere in the logs.
  //
  // A single day cannot overflow a page the way a rolling history can. The
  // query gained `from`/`to` in this same change set; not using it here was
  // the oversight.
  const { data } = await assignmentService.list(
    { from: day, to: day, page: 1, per_page: 50 } as Parameters<
      typeof assignmentService.list
    >[0],
    serviceActor
  );

  const onDay = (data as ShiftLike[]).filter(
    (a) => String(a.day ?? '').slice(0, 10) === day && a.status !== 'CANCELLED'
  );

  if (onDay.length === 0) return { status: 'NONE', day };
  if (onDay.length > 1) return { status: 'AMBIGUOUS', day, count: onDay.length };
  return { status: 'RESOLVED', shift: onDay[0] };
}

/** A refusal a person can act on, in their own terms. */
/** The coded form. `describeUnresolvedShift` stays for the prose. */
export function refuseUnresolvedShift(result: ShiftResolution) {
  // AMBIGUOUS needs the person to choose; NONE means no shift exists to act
  // on, which a different day might fix.
  return refuse(
    result.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'NOT_FOUND',
    describeUnresolvedShift(result)
  );
}

export function describeUnresolvedShift(result: ShiftResolution): string {
  if (result.status === 'NONE') {
    return t('housekeeping.shift.none', { day: result.day });
  }
  if (result.status === 'AMBIGUOUS') {
    return t('housekeeping.shift.ambiguous', { count: result.count, day: result.day });
  }
  return t('housekeeping.shift.unknown');
}

/**
 * Turns an owning-service refusal into something a person can act on.
 *
 * The messages that matter are already written by the services and are
 * genuinely good ("Check-in denied: too early. Check-in opens 2 hours before
 * the shift starts."), so they are passed through rather than replaced. The
 * geofence case is the exception: "Location permission is required to check in
 * at this hotel" is true but leaves someone stuck, since the assistant has no
 * location to offer. That one gains the next step.
 */
/**
 * The coded form of a service refusal.
 *
 * The geofence cases are UNAVAILABLE rather than NOT_FOUND: the shift exists
 * and the person is entitled to it, but this channel cannot complete it. That
 * distinction is what stops a model retrying a check-in it can never perform.
 */
export function refuseWriteFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const code =
    /location permission is required|outside the hotel geofence/i.test(message)
      ? 'UNAVAILABLE'
      : /already/i.test(message)
        ? 'ALREADY_DONE'
        : 'NOT_FOUND';
  return refuse(code, explainWriteFailure(error));
}

export function explainWriteFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  if (/location permission is required/i.test(message)) {
    return t('housekeeping.write.locationRequired');
  }
  if (/outside the hotel geofence/i.test(message)) {
    return t('housekeeping.write.outsideHotel');
  }
  return message;
}

// ---------------------------------------------------------------------------
// Clocking in and out
// ---------------------------------------------------------------------------

const CheckInArgs = z
  .object({
    // Optional and free text. `assignment_id` is deliberately absent: the
    // shift is resolved from the actor's own roster, never named by the model.
    notes: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

type CheckInArgs = z.infer<typeof CheckInArgs>;

export const checkInToMyShift = registerTool<CheckInArgs>({
  name: 'attendance.check_in',
  description:
    "Clock the authenticated user IN to their own shift for today. Use for \"I'm " +
    'starting work", "clock me in", "ich fange jetzt an", "I have arrived", "im ' +
    'here", "ich bin da" -- a worker announcing that they have turned up is asking ' +
    "to be clocked in, not making conversation. Only ever acts on the caller's own " +
    'shift. Returns the time recorded.\n\n' +
    'TODAY ONLY, and the time recorded is the time RIGHT NOW. It cannot fix a past ' +
    'day. If someone says they forgot to clock in yesterday, or gives any time other ' +
    'than now, do NOT call this -- it would clock them in for today instead, which ' +
    'is a different and wrong thing. Tell them a manager has to correct a past ' +
    'record.\n\n' +
    'ONLY FOR SOMEONE ANNOUNCING THEY HAVE ARRIVED. A QUESTION about attendance is ' +
    'not an arrival: "give me a summary of today\'s attendance", "my attendance", ' +
    '"how many hours have I done" are all reads -- use attendance.my_hours. The word ' +
    '"attendance" on its own never means clock me in.',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,

  interfaceRef: 'IF-ATT-CheckIn (attendance/service.ts checkIn())',
  approvalRef:
    APPROVED_2026_09_09 + ' Registration note: ' +
    "2026-09-08 blanket approval covers the thirteen tools registered on that date " +
    'and explicitly does not extend to later ones. Writes a timestamped payroll ' +
    'record the worker cannot themselves retract, which is why it is HIGH_RISK.',

  args: CheckInArgs,
  permission: 'attendance:write-own',
  scopeCheck: 'self',

  invoke: async (args, actor) => {
    const day = todayIso();
    const resolved = await resolveMyShift(actor, day);
    if (resolved.status !== 'RESOLVED') {
      return refuseUnresolvedShift(resolved);
    }

    const serviceActor = toServiceActor(actor);
    try {
      const record = await attendanceService.checkIn(
        {
          assignment_id: resolved.shift.id,
          ...(args.notes ? { notes: args.notes } : {}),
          // No coordinates: a chatbot has none. checkIn() decides whether
          // location is REQUIRED from the hotel's own configuration, so a
          // geofenced hotel refuses this rather than letting it through.
        } as Parameters<typeof attendanceService.checkIn>[0],
        serviceActor.userId,
        serviceActor.role
      );
      return { checkedIn: true, at: record.check_in_at, status: record.status };
    } catch (error) {
      return refuseWriteFailure(error);
    }
  },

  compress: (raw: unknown): CompactResult => {
    const r = raw as { at?: string | null; status?: string } | null;
    if (!r) return { summary: t('housekeeping.nothingRecorded'), data: null };
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };

    const time = r.at ? berlinTime(r.at) : t('housekeeping.now');
    const late = r.status === 'LATE' ? ` ${t('housekeeping.checkIn.late')}` : '';
    return {
      summary: `${t('housekeeping.checkIn.done', { time })}${late}`,
      data: { checked_in_at: r.at, status: r.status },
    };
  },
  maxResultTokens: 80,
});

const CheckOutArgs = z
  .object({
    notes: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();

type CheckOutArgs = z.infer<typeof CheckOutArgs>;

export const checkOutOfMyShift = registerTool<CheckOutArgs>({
  name: 'attendance.check_out',
  description:
    "Clock the authenticated user OUT of their own shift for today -- the TIME CLOCK, " +
    'which is what a worker does at the end of every shift. Use for "I am done for ' +
    'today", "I am finished", "clock me out", "Feierabend", "going home now", "im ' +
    'off now", "ich gehe jetzt", and anything else about leaving or ending the ' +
    "working day. Only ever acts on the " +
    "caller's own shift. Returns the time recorded.\n\n" +
    'Prefer this whenever someone means they have stopped working. Only if they ' +
    'explicitly say they want the shift RECORD marked complete does ' +
    'assignments.complete_my_shift apply instead.',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,

  interfaceRef: 'IF-ATT-UpdateAttendance (attendance/service.ts update())',
  approvalRef:
    APPROVED_2026_09_09 + ' Registration note: ' +
    'payroll record with a timestamp the worker cannot themselves change afterwards.',

  args: CheckOutArgs,
  // The SELF token, even though PATCH /attendance/:id enforces none: this tool
  // reaches only the self branch of update(), and a manager's correction path
  // through the same route is a different capability that must not be implied.
  permission: 'attendance:write-own',
  scopeCheck: 'self',

  invoke: async (args, actor) => {
    const day = todayIso();
    const resolved = await resolveMyShift(actor, day);
    if (resolved.status !== 'RESOLVED') {
      return refuseUnresolvedShift(resolved);
    }

    const serviceActor = toServiceActor(actor);

    // The attendance row is found through the owning service, filtered by the
    // shift just resolved -- never by an id the model supplied. The service
    // narrows to the caller's own rows for a self-scoped role regardless.
    const { data } = await attendanceService.list(
      { assignment_id: resolved.shift.id, page: 1, per_page: 1 } as Parameters<
        typeof attendanceService.list
      >[0],
      serviceActor
    );

    const row = (data as Array<{ id: string; check_out_at?: string | null }>)[0];

    if (!row) {
      return refuse('NOT_FOUND', t('housekeeping.checkOut.notIn'));
    }
    if (row.check_out_at) {
      return refuse('ALREADY_DONE', t('housekeeping.checkOut.already'));
    }

    try {
      const updated = await attendanceService.update(
        row.id,
        { check_out_at: new Date().toISOString(), ...(args.notes ? { notes: args.notes } : {}) },
        serviceActor.userId,
        serviceActor.role,
        serviceActor.scope ?? null
      );
      return { checkedOut: true, at: updated.check_out_at };
    } catch (error) {
      return refuseWriteFailure(error);
    }
  },

  compress: (raw: unknown): CompactResult => {
    const r = raw as { at?: string | null } | null;
    if (!r) return { summary: t('housekeeping.nothingRecorded'), data: null };
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    const time = r.at ? berlinTime(r.at) : t('housekeeping.now');
    return { summary: t('housekeeping.checkOut.done', { time }), data: { checked_out_at: r.at } };
  },
  maxResultTokens: 80,
});

// ---------------------------------------------------------------------------
// Logging the work
// ---------------------------------------------------------------------------

const LogRoomArgs = z
  .object({
    room_number: z.string().trim().min(1).max(20),
  })
  .strict();

type LogRoomArgs = z.infer<typeof LogRoomArgs>;

export const logRoomCleaned = registerTool<LogRoomArgs>({
  name: 'rooms.log_cleaned',
  // Retired by the room board (owner, 2026-12-14 tool audit): with the board
  // on, "done with 214" had two tools for one cleaner -- this one unconfirmed,
  // housekeeping.finish_room confirmed -- and the model could pick either.
  // finish_room still writes the typed log for a hotel with no room list.
  retiredByRoomBoard: true,
  description:
    'Record one room the authenticated user has just cleaned, on their own shift ' +
    'today. Use for "done with 214", "Zimmer 214 fertig", "I finished room 12". One ' +
    'room per call.',
  // LOW_RISK, and the only write here that is not confirmed. A worker logs
  // rooms many times a shift, and a confirmation on each would make the tool
  // slower than the app it exists to replace. It earns that: the worker can
  // correct or delete their own room log (rooms/service.ts updateRoom,
  // deleteRoom, both self-scoped), so a mistyped number is fixable by the
  // person who made it -- which is exactly the reversibility ADR-053 item 5
  // leaves to per-tool judgement at this tier.
  tier: 'LOW_RISK_WRITE',
  confirm: false,

  interfaceRef: 'IF-ROOM-LogRoom (rooms/service.ts logRoom())',
  approvalRef:
    APPROVED_2026_09_09 + ' Registration note: ' +
    'unconfirmed write in this batch; the reversibility argument for that is at the ' +
    'tier declaration above.',

  args: LogRoomArgs,
  permission: 'rooms:write',
  scopeCheck: 'self',
  // Offered only to people who work shifts themselves (2026-12-09):
  // managers hold this token too, and the model picked it for them.
  audience: SHIFT_STAFF,

  invoke: async (args, actor) => {
    // Room board (2026-12-13): a room this worker started on the board is
    // finished with the confirmed housekeeping.finish_room, never logged bare
    // here. Checked first: the board knows a night shift's day; the lookup
    // below only knows Berlin-today.
    const pointer = await boardFinishPointer(actor, args.room_number);
    if (pointer) return pointer;

    const day = todayIso();
    const resolved = await resolveMyShift(actor, day);
    if (resolved.status !== 'RESOLVED') {
      return refuseUnresolvedShift(resolved);
    }

    try {
      const log = await roomService.logRoom(
        resolved.shift.id,
        args.room_number,
        toServiceActor(actor) as Parameters<typeof roomService.logRoom>[2]
      );
      return { logged: true, room: log.room_number };
    } catch (error) {
      // Duplicate rooms, closed logging windows and rework assignments all
      // surface here with the owning service's own wording, which is better
      // than anything restated at this layer.
      return refuseWriteFailure(error);
    }
  },

  compress: (raw: unknown): CompactResult => {
    const r = raw as { room?: string } | null;
    if (!r) return { summary: t('housekeeping.nothingRecorded'), data: null };
    const refusal = asRefusal(raw);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };
    return { summary: t('housekeeping.roomLogged', { room: r.room ?? '' }), data: { room: r.room } };
  },
  maxResultTokens: 60,
});

const MyRoomsArgs = z
  .object({
    day: isoDate.optional(),
  })
  .strict();

type MyRoomsArgs = z.infer<typeof MyRoomsArgs>;

export const listMyRoomsToday = registerTool<MyRoomsArgs>({
  name: 'rooms.my_rooms',
  // Replaced by the room board (ROOM_BOARD_PLAN step 6): retired while FEATURE_ROOM_BOARD is on.
  retiredByRoomBoard: true,
  description:
    'List the rooms the authenticated user has logged as cleaned, for today or a ' +
    'given day. Use for "how many rooms have I done", "which rooms did I log", ' +
    '"wie viele Zimmer habe ich geschafft". Defaults to today; give another day as ' +
    'YYYY-MM-DD. Returns the room numbers logged and reports any sent back for rework.',
  tier: 'READ_ONLY',
  confirm: false,

  interfaceRef: 'IF-ROOM-ListMyRooms (rooms/service.ts listMyRooms())',
  approvalRef:
    APPROVED_2026_09_09 + ' Registration note: ' +
    'Self-scoped + READ_ONLY, the same envelope as assignments.list_mine.',

  args: MyRoomsArgs,
  permission: 'rooms:read',
  scopeCheck: 'self',

  invoke: async (args, actor) => {
    // listMyRooms filters on the actor's own worker_id internally; the day is
    // the only thing this tool supplies.
    return roomService.listMyRooms(
      toServiceActor(actor) as Parameters<typeof roomService.listMyRooms>[0],
      args.day
    );
  },

  compress: (raw: unknown): CompactResult => {
    const r = raw as {
      rooms?: Array<{ room_number?: string }>;
      needs_rework?: Array<{ room_number?: string }>;
    } | null;

    const rooms = r?.rooms ?? [];
    const rework = r?.needs_rework ?? [];

    if (rooms.length === 0 && rework.length === 0) {
      return { summary: t('housekeeping.logged.none'), data: { count: 0 } };
    }

    const numbers = rooms.map((x) => x.room_number).filter(Boolean);
    const reworkNote =
      rework.length > 0
        ? ` ${t('housekeeping.logged.rework', {
            count: rework.length,
            rooms: rework
              .map((x) => x.room_number)
              .filter(Boolean)
              .join(', '),
          })}`
        : '';

    return {
      summary: `${t(rooms.length === 1 ? 'housekeeping.logged.one' : 'housekeeping.logged.other', { count: rooms.length, rooms: numbers.join(', ') })}${reworkNote}`,
      // Room numbers only -- no log ids, no assignment id, no worker id.
      data: { count: rooms.length, rooms: numbers, needs_rework: rework.length },
    };
  },
  maxResultTokens: 300,
});


/* ------------------------------------------------------------------ *
 * attendance.my_hours
 * ------------------------------------------------------------------ */

/**
 * HOW LONG THE WORKER ACTUALLY WORKED.
 *
 * FOUND 2026-09-10 by probing with the words workers use. "how many hours did
 * i do this week" selected `analytics.my_stats`, which is the closest thing on
 * offer and returns completed shifts, rooms cleaned and a rating -- and no
 * hours at all. `WorkerStats` has no hours field. So the worker asked about
 * hours and was answered, confidently, about something else.
 *
 * That is a missing capability, not a routing mistake: the minutes are in
 * `Attendance.minutes_worked` and nothing exposed them. Hours are also the
 * question most likely to be asked in the first place -- they are what people
 * are paid for.
 *
 * SELF-SCOPED WITH NO TOKEN, like the rest of this file's reads. `GET
 * /attendance` enforces none: the service narrows `where.worker_id` to the
 * caller for a self-scoped role, and that narrowing IS the control. Declared
 * honestly as `null` with a rationale rather than inventing a token the route
 * does not check -- which `assertValidRegistration` permits only for a
 * READ_ONLY, self-scoped tool, and this is both.
 */
const MyHoursArgs = z
  .object({
    from: isoDate.optional(),
    to: isoDate.optional(),
  })
  .strict()
  .refine((v) => (v.from == null) === (v.to == null), {
    message: 'from and to must be given together',
    path: ['to'],
  });

type MyHoursArgs = z.infer<typeof MyHoursArgs>;

export const myHours = registerTool<MyHoursArgs>({
  name: 'attendance.my_hours',
  description:
    'Add up the hours the authenticated worker actually worked, from their own ' +
    'clock-in and clock-out records. Use for "how many hours did I do this week", ' +
    '"how long did I work today", "wie viele Stunden habe ich gearbeitet", "how ' +
    'much have I worked this month". Pass from and to as YYYY-MM-DD -- both, or ' +
    'neither, in which case it answers for today. Returns the total hours and how ' +
    'many shifts they came from.\n\n' +
    'This is also the tool for the worker\'s own ATTENDANCE as a question: "give me a ' +
    "summary of today's attendance\", \"my attendance\", \"was I on time\". Asking about " +
    'attendance is a READ -- it never means clock me in (attendance.check_in is only ' +
    'for someone announcing they have just arrived).\n\n' +
    'This is TIME WORKED. It gives both the clock time (check-in to check-out) and the EARNED ' +
    'time: the ideal minutes of the rooms they finished, plus a 30-minute break once over 4 hours ' +
    '(owner, 2026-12-15). Also for "how much time have I earned", "how many hours do my rooms ' +
    'count for", "Arbeitszeit diese Woche". For how many shifts or rooms were completed, or a ' +
    'rating, use analytics.my_stats instead -- that one does not report hours.',
  tier: 'READ_ONLY',
  confirm: false,

  interfaceRef: 'IF-ATT-List (attendance/service.ts list())',
  approvalRef:
    APPROVED_2026_09_09 +
    ' Registration note: READ_ONLY over the caller\'s OWN attendance rows; adds no field the worker cannot already read.',

  args: MyHoursArgs,
  permission: null,
  permissionRationale:
    'GET /attendance enforces no permission token; authentication plus the ' +
    "service's own self-scoping (isSelfScopedRole narrows where.worker_id to the " +
    'caller) is the control. READ_ONLY and self-scoped, which assertValidRegistration ' +
    'requires for any token-less tool.',
  scopeCheck: 'self',

  invoke: async (args, actor) => {
    const day = args.from ?? todayIso();
    const to = args.to ?? day;

    const { data } = await attendanceService.list(
      { from: day, to, page: 1, per_page: 100 } as never,
      toServiceActor(actor)
    );

    const rows = (data ?? []) as Array<{ minutes_worked?: number | null; earned_minutes?: number; earned_break_minutes?: number; rooms_finished?: number }>;
    // Earned time (owner, 2026-12-15): per shift, rooms' ideal minutes with
    // the break already applied per shift by the attendance record.
    const earned = rows.reduce((sum, r) => sum + (r.earned_minutes ?? 0), 0);
    const earnedBreaks = rows.reduce((sum, r) => sum + (r.earned_break_minutes ?? 0), 0);
    const roomsFinished = rows.reduce((sum, r) => sum + (r.rooms_finished ?? 0), 0);
    // Only rows that actually recorded time. A no-show or a shift still in
    // progress has no minutes, and counting it as zero would be honest about
    // the total but misleading about the shift count.
    const worked = rows.filter((r) => typeof r.minutes_worked === 'number' && r.minutes_worked > 0);
    const minutes = worked.reduce((sum, r) => sum + (r.minutes_worked ?? 0), 0);

    return { from: day, to, minutes, shifts: worked.length, open: rows.length - worked.length, earned, earned_breaks: earnedBreaks, rooms_finished: roomsFinished };
  },

  compress: (raw: unknown): CompactResult => {
    const result = raw as
      | { from?: string; to?: string; minutes?: number; shifts?: number; open?: number; earned?: number; earned_breaks?: number; rooms_finished?: number }
      | null;
    if (!result) return { summary: t('housekeeping.nothingFound'), data: null };
    const refusal = asRefusal(result);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };

    const minutes = result.minutes ?? 0;
    const period =
      result.from === result.to
        ? t('housekeeping.onDay', { day: result.from ?? '' })
        : t('housekeeping.hours.between', { from: result.from ?? '', to: result.to ?? '' });

    const roomsFinished = result.rooms_finished ?? 0;
    const withBreak = (result.earned_breaks ?? 0) > 0;
    const earnedKey = withBreak
      ? roomsFinished === 1 ? 'housekeeping.hours.earnedBreakOne' : 'housekeeping.hours.earnedBreakOther'
      : roomsFinished === 1 ? 'housekeeping.hours.earnedOne' : 'housekeeping.hours.earnedOther';
    const earnedLine =
      roomsFinished > 0 ? ` ${t(earnedKey, { earned: formatEarned(result.earned ?? 0), count: roomsFinished })}` : '';
    if ((result.shifts ?? 0) === 0) {
      if (earnedLine) {
        return {
          summary: `${t('housekeeping.hours.noneClockedOut', { period })}${earnedLine}`,
          data: { from: result.from, to: result.to, hours: 0, shifts: 0, earned_minutes: result.earned ?? 0, rooms_finished: result.rooms_finished ?? 0 },
        };
      }
      return {
        summary: t('housekeeping.hours.noneFinished', { period }),
        data: { from: result.from, to: result.to, hours: 0, shifts: 0 },
      };
    }

    // One decimal: "7.5 hours" is how people say it. Minutes kept in the data
    // for anything that needs to be exact.
    const hours = Math.round((minutes / 60) * 10) / 10;
    const open = result.open ?? 0;
    const stillOpen = open > 0 ? ` ${t(open === 1 ? 'housekeeping.hours.openOne' : 'housekeeping.hours.openOther', { count: open })}` : '';

    return {
      summary:
        t(result.shifts === 1 ? 'housekeeping.hours.totalOne' : 'housekeeping.hours.totalOther', { hours, count: result.shifts ?? 0, period }) +
        `${earnedLine}${stillOpen}`,
      data: { from: result.from, to: result.to, hours, minutes, shifts: result.shifts, earned_minutes: result.earned ?? 0, rooms_finished: result.rooms_finished ?? 0 },
    };
  },
  maxResultTokens: 180,
});

/**
 * HH:MM in Europe/Berlin. Check-in and check-out answered in UTC
 * (`toISOString().slice(11, 16)`), an hour early in winter: a worker who
 * checked in at 07:02 was told "06:02" (found converting these replies, D24/
 * D14, 2026-12-23).
 */
function berlinTime(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: CALENDAR_TIMEZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
}

/** 150 -> "2h 30m". */
function formatEarned(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m} min`;
}

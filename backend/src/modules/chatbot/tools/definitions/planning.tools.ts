import { z } from 'zod';
import { isoDate } from '../schema-primitives.js';
import { calendarService } from '../../../calendar/service.js';
import { attendanceService } from '../../../attendance/service.js';
import { assignmentService } from '../../../assignments/service.js';
import { jobRequestService } from '../../../job-requests/service.js';
import { userService } from '../../../users/service.js';
import {
  refuseUnresolved,
  refuseUnresolvedHotel,
  resolveHotelReference,
  resolveWorkerReference,
} from '../worker-reference.js';
import { nameMatchesQuery, closeNamesTo } from '../name-match.js';
import { toServiceActor } from '../actor.js';
import { registerTool } from '../registry.js';
import { asRefusal, refuse } from '../tool-errors.js';
import { t, type ReplyKey } from '../../i18n/replies.js';
import { APPROVED_2026_09_09_PLANNING, APPROVED_2026_12_09_ORLA_TOOL_FIXES } from '../approvals.js';
import { isJobDispatchPhase2Enabled } from '../../../../config/feature-flags.js';
import type { SkillTag } from '@prisma/client';
// The Europe/Berlin "today", shared with the daily-operations tools rather than
// recomputed: a UTC date here would give a night-shift manager yesterday.
import { todayIso } from './daily-operations.tools.js';
import { CALENDAR_TIMEZONE } from '../../../../lib/utils.js';

/**
 * PLANNING TOOLS -- the four capabilities a route-by-route gap analysis
 * (2026-09-09) found missing from a registry that could already act.
 *
 * Two were genuine holes in a workflow the assistant otherwise completes:
 *
 *   - The assistant could PLACE a worker on a day but could not first ask who
 *     was free, so it could perform the write without the reasoning step that
 *     precedes it.
 *   - Workers could list and accept staffing broadcasts, but no tool created
 *     one -- an asymmetry that left the manager's half of that workflow off
 *     the assistant entirely.
 *
 * Two are the reads a manager actually asks for hour to hour, and which
 * `assignments.list_for_my_team` only looks like it answers. Three different
 * questions hide behind "who is working": who is SCHEDULED (that tool), who
 * actually SHOWED UP (`attendance.team_status`), and who EXISTS at all
 * (`users.find_team_member`). Their descriptions name each other for exactly
 * that reason -- the 2026-09-09 check_out/complete_my_shift collision showed
 * that two tools sharing one natural phrase cannot be separated by the model,
 * only by the manifest.
 *
 * WHAT IS NOT HERE, deliberately. The same analysis listed capabilities the
 * platform exposes over HTTP and this registry refuses: credentials and
 * sessions, role/email mutation and user deletion, consent decisions,
 * subject-rights exports, hotel and group creation or deletion, bulk employee
 * import, the quality leaderboard (it rides the documented OQ-ANALYTICS-01
 * authorization gap), the audit log, notification-outbox internals, and
 * geolocation history. Manager timesheet correction is refused for a reason
 * worth stating separately: it is the platform's most payroll-fraud-sensitive
 * write, and a worker cannot reach it at all by design -- attendance
 * `update()` forces server time on the self branch and rejects an already
 * closed record precisely to stop time manipulation. None of that is relaxed
 * here.
 *
 * Every tool below is team-scoped, never worker-reachable, and re-derives its
 * actor from `req.auth` like the rest of the registry. The services keep
 * their own gates: `getAvailability` re-checks `isWorkerInGroupScope`,
 * `listUsers` is default-deny scope-resolved, `attendanceService.list`
 * branches on role, and `jobRequestService.create` re-checks scope. Nothing a
 * model emits is an authorization input.
 */

/* ------------------------------------------------------------------ *
 * calendar.check_availability
 * ------------------------------------------------------------------ */

/**
 * The read that `assignments.place_worker` always needed.
 *
 * `day` is a REAL argument, not decoration: `getAvailability` was today-only
 * until 2026-09-09, and shipping a tool that accepted a date and quietly
 * answered about today would have been the exact defect class this repository
 * keeps finding. The service was made day-aware instead, defaulting to today
 * so the HTTP route it also serves did not change behaviour.
 *
 * "Available" means what the service means by it and nothing more: no active
 * assignment that day and no blocking absence. It is not a statement about
 * contracted hours, working-time limits, or whether the person wants the
 * shift -- so the description says "free to be placed", not "free".
 */
const CheckAvailabilityArgs = z
  .object({
    worker_name: z.string().trim().min(2).max(80),
    day: isoDate,
    // A NAME, not an id -- the roster is a property of a hotel, and an admin
    // or regional manager covers several and must say which.
    hotel_name: z.string().trim().min(2).max(120).optional(),
  })
  .strict();

type CheckAvailabilityArgs = z.infer<typeof CheckAvailabilityArgs>;

export const checkAvailability = registerTool<CheckAvailabilityArgs>({
  name: 'calendar.check_availability',
  description:
    'Check whether ONE named staff member (worker or checker) is free to be placed on a given day. Use for ' +
    '"is Anna free on Thursday?", "can Tomasz work Monday?", "ist Maria am Freitag ' +
    'frei?". Give the worker\'s name as they are known at the hotel and the day as ' +
    'YYYY-MM-DD. Returns whether that worker is free on that day, meaning they have ' +
    'no shift already booked and no sick or vacation day recorded.\n\n' +
    'This answers about ONE named person, not a list. It does NOT show who is ' +
    'scheduled (use assignments.list_for_my_team), who has clocked in ' +
    '(attendance.team_status), or who is on the team at all ' +
    '(users.find_team_member). It books nothing -- use assignments.place_many ' +
    'to actually place someone.',
  tier: 'READ_ONLY',
  confirm: false,

  interfaceRef: 'IF-CAL-GetAvailability (calendar/service.ts getAvailability())',
  approvalRef:
    APPROVED_2026_09_09_PLANNING +
    ' Registration note: reads one in-scope worker\'s free/busy for one day; discloses no absence reason.',

  args: CheckAvailabilityArgs,
  permission: 'staffing:read',
  // 'none' for the same reason as place_worker: there is no hotel ARGUMENT to
  // pre-check. The hotel comes from the actor's own scope inside invoke(),
  // and getAvailability re-checks group scope itself regardless.
  scopeCheck: 'none',

  invoke: async (args, actor) => {
    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') return refuseUnresolvedHotel(hotel);

    const resolved = await resolveWorkerReference(args.worker_name, actor, hotel.hotelId);
    if (resolved.status !== 'RESOLVED') return refuseUnresolved(resolved);

    const availability = await calendarService.getAvailability(
      resolved.workerId,
      toServiceActor(actor),
      args.day
    );

    return { worker: resolved.fullName, day: args.day, available: availability.available };
  },

  compress: (raw: unknown) => {
    const result = raw as { worker?: string; day?: string; available?: boolean } | null;
    if (!result) return { summary: t('planning.summary.nothingFound'), data: null };
    const refusal = asRefusal(result);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };

    return {
      summary: result.available
        ? t('planning.availability.free', { worker: result.worker ?? '', day: result.day ?? '' })
        : t('planning.availability.notFree', { worker: result.worker ?? '', day: result.day ?? '' }),
      // Deliberately no reason for the "not free": whether it is a shift, a
      // sick day or a holiday is the worker's business, and the manager can
      // read their calendar directly if they need it.
      data: { worker: result.worker, day: result.day, available: result.available },
    };
  },
  maxResultTokens: 80,
});

/* ------------------------------------------------------------------ *
 * job_requests.create_broadcast
 * ------------------------------------------------------------------ */

/**
 * The manager's half of a workflow whose worker half already shipped.
 *
 * `job_requests.list_open` and `job_requests.accept` let a worker find and
 * take a shift; nothing let a manager raise one, so the assistant could close
 * that loop only from one end.
 *
 * IT CREATES THE REQUEST OPEN. It used to pin `status: DRAFT`, and that was
 * wrong twice over.
 *
 * WRONG ON THE FACTS. The justification written here was that "publishing to
 * OPEN broadcasts to every eligible worker in scope -- push notifications and
 * email to potentially hundreds of people". It does not. `create()` sets the
 * status and `published_at` and enqueues nothing; the worker fan-out
 * (`enqueueRosterPublished`) belongs to a different method entirely. An OPEN
 * request becomes VISIBLE in the marketplace to workers who look. The blast
 * radius the DRAFT was protecting against did not exist.
 *
 * WRONG ON THE DESIGN, which matters more. A confirmed action that then does
 * half the job makes the confirmation meaningless. The manager was shown the
 * exact request, approved it, and got a draft plus an instruction to go and
 * finish it somewhere else -- and this platform has no draft workflow anyone
 * was asking for. The confirmation IS the human approval; `ADR-053` item 5
 * exists to put a person in front of the write, not to downgrade the write
 * after they say yes.
 *
 * So: confirm, then do the thing. Anyone who genuinely wants a draft can
 * create one in the web UI, which has that control and always did.
 *
 * `confirm: true` despite being LOW_RISK_WRITE, and now for a real reason:
 * the request becomes visible to workers who may act on it, and the argument
 * list is long enough (position, headcount, date, two times) that a misheard
 * number is likely and cheap to catch before it is live.
 *
 * NOT EXPOSED, deliberately: `hourly_rate`, `currency`, `requirements` and
 * `expires_at`. Pay in particular is a term of employment and does not belong
 * in a dictated sentence; the manager sets it on the draft where the number is
 * visible next to everything else it affects.
 */
/**
 * The skills a job request can ask for, in the words managers use.
 * `any` is the app's "No specific skill required" line (skill: null).
 */
const SKILL_WORDS = {
  cleaner: 'CLEANER',
  public_areas: 'PUBLIC_SERVICE',
  kitchen: 'KITCHEN_DISHWASHER',
  waiter: 'WAITER',
  any: null,
} as const;

const CreateBroadcastArgs = z
  .object({
    // Which kind of staff: workers (by skill) or checkers. NOT `role` -- that
    // is a FORBIDDEN_ARG_KEY (see users.find_team_member).
    staff_type: z.enum(['worker', 'checker']).default('worker'),
    // One line per skill, like the app's "Skills needed". Replaces the old
    // free-text `position` + `workers_needed`, which let the model invent a
    // "housekeeper" job title that matched no skill and reached nobody.
    skills: z
      .array(
        z
          .object({
            count: z.number().int().positive().max(50),
            skill: z.enum(['cleaner', 'public_areas', 'kitchen', 'waiter', 'any']),
          })
          .strict()
      )
      .min(1)
      .max(4),
    shift_date: isoDate,
    // The service takes HH:MM; validated here so a bad time fails at PROPOSAL
    // time rather than after the manager has confirmed a call that cannot run.
    shift_start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be HH:MM'),
    shift_end_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be HH:MM'),
    hotel_name: z.string().trim().min(2).max(120).optional(),
  })
  .strict();

type CreateBroadcastArgs = z.infer<typeof CreateBroadcastArgs>;

export const createBroadcast = registerTool<CreateBroadcastArgs>({
  name: 'job_requests.create_broadcast',
  description:
    'Raise a job request: offer a shift to every free, eligible staff member at a hotel so ' +
    'they can accept it, and notify them. Use for "I need 3 cleaners on Thursday 8am to 4pm", ' +
    '"raise a job request for two kitchen staff tomorrow", "I need a checker on Friday", ' +
    '"ich brauche zwei Reinigungskräfte am Montag". Give the skills needed with a count each ' +
    '(cleaner -- also housekeeper or room attendant --, public_areas, kitchen, waiter, or any), ' +
    'staff_type checker instead when checkers are wanted, the date as YYYY-MM-DD, and the start ' +
    'and end times as HH:MM. Returns what was raised and that staff were notified.\n\n' +
    'Pay rate is set in the app, not here. To put a specific NAMED person on the calendar ' +
    'plan instead of asking for volunteers, use assignments.place_many.',
  tier: 'LOW_RISK_WRITE',
  confirm: true,

  interfaceRef: 'IF-JR-RaiseBroadcast (job-requests/service.ts raiseBroadcast())',
  approvalRef:
    APPROVED_2026_12_09_ORLA_TOOL_FIXES +
    ' Registration note: raises the same skill-slot job request as the app, OPEN and notified on ' +
    'confirmation; workers or checkers; pay rate stays in the app. Previously created a plain ' +
    'work request (create()) that notified nobody and could not be accepted through Orla.',

  args: CreateBroadcastArgs,
  permission: 'staffing:write',
  scopeCheck: 'none',

  invoke: async (args, actor) => {
    // The same switch the HTTP route obeys: with phase 2 off, job requests do
    // not exist on this deployment, and saying so beats a silent fallback to
    // a different kind of request.
    if (!isJobDispatchPhase2Enabled()) {
      return refuse('NOT_FOUND', t('planning.broadcast.disabled'));
    }

    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') return refuseUnresolvedHotel(hotel);

    // The service's own rule, restated so an impossible shift is refused
    // before anything is written rather than stored and puzzled over later.
    if (args.shift_end_time <= args.shift_start_time) {
      return refuse(
        'NEEDS_INPUT',
        t('planning.broadcast.endBeforeStart', { end: args.shift_end_time, start: args.shift_start_time })
      );
    }

    const checkers = args.staff_type === 'checker';
    // Checkers carry no skill tags: the app sends one "no specific skill"
    // line for them (requests/broadcasts/new/page.tsx), and so does this.
    const lines = checkers
      ? [{ skill: null, headcount: args.skills.reduce((n, l) => n + l.count, 0) }]
      : args.skills.map((l) => ({ skill: SKILL_WORDS[l.skill] as SkillTag | null, headcount: l.count }));

    await jobRequestService.raiseBroadcast(
      {
        hotel_id: hotel.hotelId,
        target_role: checkers ? 'CHECKER' : 'WORKER',
        shift_date: args.shift_date,
        shift_start_time: args.shift_start_time,
        shift_end_time: args.shift_end_time,
        skills: lines,
      },
      toServiceActor(actor)
    );

    return {
      hotel: hotel.name,
      staff_type: args.staff_type,
      skills: checkers
        ? [{ count: lines[0]!.headcount, skill: 'checker' }]
        : args.skills.map((l) => ({ count: l.count, skill: l.skill })),
      shift_date: args.shift_date,
      shift_start_time: args.shift_start_time,
      shift_end_time: args.shift_end_time,
    };
  },

  compress: (raw: unknown) => {
    const result = raw as
      | {
          hotel?: string;
          skills?: Array<{ count: number; skill: string }>;
          shift_date?: string;
          shift_start_time?: string;
          shift_end_time?: string;
        }
      | null;
    if (!result) return { summary: t('planning.broadcast.nothingCreated'), data: null };
    const refusal = asRefusal(result);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };

    // In the turn's language (D24): planning.skill.<skill>One / <skill>Other.
    const KNOWN = ['cleaner', 'public_areas', 'kitchen', 'waiter', 'any', 'checker'];
    const what = (result.skills ?? [])
      .map((l) =>
        KNOWN.includes(l.skill)
          ? t(`planning.skill.${l.skill}${l.count === 1 ? 'One' : 'Other'}` as ReplyKey, { count: l.count })
          : `${l.count} ${l.skill}`
      )
      .join(t('planning.common.and'));
    return {
      summary: t('planning.broadcast.raised', {
        what,
        hotel: result.hotel ?? '',
        day: result.shift_date ?? '',
        start: result.shift_start_time ?? '',
        end: result.shift_end_time ?? '',
      }),
      data: {
        hotel: result.hotel,
        skills: result.skills,
        shift_date: result.shift_date,
        status: 'OPEN',
      },
    };
  },
  maxResultTokens: 120,
});

/* ------------------------------------------------------------------ *
 * attendance.team_status
 * ------------------------------------------------------------------ */

/**
 * Who actually turned up -- distinct from who was scheduled.
 *
 * `assignments.list_for_my_team` answers the PLAN. This answers the FACT, and
 * the gap between them is the manager's most time-critical question of the
 * day: a no-show has an assignment and no check-in, so the plan alone cannot
 * show it. `attendanceService.list` filters on `expected_start` rather than
 * `check_in_at` for precisely that reason -- a no-show must still appear.
 *
 * Names come from `AttendanceDto.worker`, which the DTO already resolves for
 * its read paths. Reporting tools on this platform have twice shipped with a
 * blank worker column because a DTO carried only ids; that is checked here
 * rather than assumed.
 */
const TeamStatusArgs = z
  .object({
    // Optional: "who has clocked in?" means today, and forcing the manager to
    // say so would be worse than defaulting.
    day: isoDate.optional(),
    hotel_name: z.string().trim().min(2).max(120).optional(),
  })
  .strict();

type TeamStatusArgs = z.infer<typeof TeamStatusArgs>;

/** Enough rows to answer a shift's worth of question without flooding context. */
const TEAM_STATUS_LIMIT = 40;

export const teamStatus = registerTool<TeamStatusArgs>({
  name: 'attendance.team_status',
  description:
    'Show who has actually clocked in and out today, and who has not turned up. ' +
    'Use for "who has clocked in?", "did Anna arrive?", "is anyone missing this ' +
    'morning?", "wer ist heute da?". The day is optional and defaults to today; ' +
    'give it as YYYY-MM-DD for another day. Returns each worker with their ' +
    'check-in and check-out times, how many minutes late they were if they ' +
    'were late, or that they have not checked in at all. Use it for "who is ' +
    'late?" too.\n\n' +
    'This is what ACTUALLY happened. For who is SCHEDULED to work, use ' +
    'assignments.list_for_my_team. For whether someone is free to be given a ' +
    'shift, use calendar.check_availability. For who is on the team at all, use ' +
    'users.find_team_member.',
  tier: 'READ_ONLY',
  confirm: false,

  interfaceRef: 'IF-ATT-List (attendance/service.ts list())',
  approvalRef:
    APPROVED_2026_09_09_PLANNING +
    ' Registration note: reads in-scope attendance rows the caller can already read over HTTP; adds no field.',

  args: TeamStatusArgs,
  permission: 'staffing:read',
  scopeCheck: 'none',

  invoke: async (args, actor) => {
    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') return refuseUnresolvedHotel(hotel);

    const day = args.day ?? todayIso();

    const result = await attendanceService.list(
      {
        hotel_id: hotel.hotelId,
        // Both or neither: a half-open range is rejected by the schema.
        from: day,
        to: day,
        page: 1,
        per_page: TEAM_STATUS_LIMIT,
      } as never,
      toServiceActor(actor)
    );

    return { hotel: hotel.name, day, total: result.total, rows: result.data };
  },

  compress: (raw: unknown) => {
    const result = raw as
      | {
          hotel?: string;
          day?: string;
          total?: number;
          rows?: Array<{
            worker?: { full_name?: string | null } | null;
            check_in_at?: string | null;
            check_out_at?: string | null;
            minutes_late?: number | null;
            status?: string;
          }>;
        }
      | null;
    if (!result) return { summary: t('planning.summary.nothingFound'), data: null };
    const refusal = asRefusal(result);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };

    const rows = result.rows ?? [];
    if (rows.length === 0) {
      return {
        summary: t('planning.team.noAttendance', { hotel: result.hotel ?? '', day: result.day ?? '' }),
        data: { hotel: result.hotel, day: result.day, present: 0, missing: 0 },
      };
    }

    const present = rows.filter((r) => r.check_in_at);
    const missing = rows.filter((r) => !r.check_in_at);
    const late = rows.filter((r) => typeof r.minutes_late === 'number' && r.minutes_late > 0);
    const hhmm = (iso?: string | null) => (iso ? iso.slice(11, 16) : null);

    // LATENESS, which the DTO already carried and this ignored.
    //
    // "whos late" is a manager's question every single morning, and it routes
    // here -- correctly -- but the answer listed arrival times and left them
    // to compare each against a shift start they were not shown. The service
    // computes `minutes_late` already.
    const lines = rows.slice(0, 15).map((r) => {
      const name = r.worker?.full_name ?? t('planning.team.unnamed');
      if (!r.check_in_at) return t('planning.team.notIn', { name });
      const out = hhmm(r.check_out_at);
      const late = typeof r.minutes_late === 'number' && r.minutes_late > 0
        ? t('planning.team.minutesLate', { minutes: r.minutes_late })
        : '';
      return t('planning.team.inLine', {
        name,
        in: hhmm(r.check_in_at) ?? '',
        late,
        out: out ? t('planning.team.out', { out }) : t('planning.team.stillOn'),
      });
    });

    const more = rows.length > 15 ? ` ${t('planning.common.more', { count: rows.length - 15 })}` : '';
    const capped =
      (result.total ?? 0) > TEAM_STATUS_LIMIT
        ? t('planning.team.capped', { limit: TEAM_STATUS_LIMIT, total: result.total ?? 0 })
        : '';

    return {
      summary:
        t('planning.team.head', {
          present: present.length,
          late: late.length > 0 ? t('planning.team.lateCount', { count: late.length }) : '',
          missing: missing.length,
          hotel: result.hotel ?? '',
          day: result.day ?? '',
        }) +
        `${capped} ${lines.join('; ')}${more}`,
      data: {
        hotel: result.hotel,
        day: result.day,
        present: present.length,
        missing: missing.length,
        late: late.length,
      },
    };
  },
  maxResultTokens: 400,
});

/* ------------------------------------------------------------------ *
 * users.find_team_member
 * ------------------------------------------------------------------ */

/**
 * Who is on the team at all.
 *
 * The discovery step the write tools assume. `resolveWorkerReference` turns a
 * name into an id, but the manager has to know the name first -- and after a
 * new starter or a transfer they often do not. Without this the assistant
 * could act on people it could not help you find.
 *
 * `listUsers` is default-deny scope-resolved (`resolveNonAdminScopeFilter`,
 * ADR-030 PR-4 FIND-01): a non-admin never resolves to global scope, so this
 * cannot list the platform. The page cap below is a context guard, not a
 * security one -- the scope filter is the security one, and it is the
 * service's.
 */
const FindTeamMemberArgs = z
  .object({
    // Optional: "who is on my team" is a real question with no name in it.
    name: z.string().trim().min(2).max(80).optional(),
    // NOT named `role`: that is a FORBIDDEN_ARG_KEY, and the compile-time
    // SafeArgs guard rejects it outright. The guard is right to be blunt --
    // an argument called `role` in a tool schema is one rename away from
    // reading as the CALLER's role, which is an authorization input and is
    // re-derived from req.auth, never accepted from the model.
    staff_type: z.enum(['worker', 'checker', 'manager']).optional(),
    hotel_name: z.string().trim().min(2).max(120).optional(),
  })
  .strict();

type FindTeamMemberArgs = z.infer<typeof FindTeamMemberArgs>;

const ROSTER_LIMIT = 25;

/**
 * Why someone on the list cannot be scheduled yet, in words a manager uses.
 *
 * listUsers returns applicants and paused staff alongside active ones. Listed
 * bare, "Tahir (checker)" read as "available" -- and placement, which only
 * sees ACTIVE employment, then said "not found" for the same person. Saying
 * why closes that gap instead of contradicting it.
 */
function employmentNote(r: Record<string, unknown>): string | null {
  if (r['is_active'] === false) return t('planning.roster.switchedOff');
  switch (r['employment_status']) {
    case 'PENDING':
      return t('planning.roster.pending');
    case 'DEACTIVATED':
      return t('planning.roster.paused');
    case 'REJECTED':
      return t('planning.roster.rejected');
    case 'DELETED':
      return t('planning.roster.deleted');
    default:
      return null;
  }
}

export const findTeamMember = registerTool<FindTeamMemberArgs>({
  name: 'users.find_team_member',
  description:
    'Look up who is on the team, by name or by role. Use for "who is on my team?", ' +
    '"is there a Maria at the hotel?", "list my checkers", "wer arbeitet bei uns?". ' +
    'Give a name to search for, or a staff type (worker, checker or manager) to ' +
    'list just those. Both are optional -- with neither, it lists the team. Returns each ' +
    "person's name and role.\n\n" +
    'This is the STAFF LIST, not a schedule. For who is working today use ' +
    'assignments.list_for_my_team, for who has clocked in use ' +
    'attendance.team_status, and for whether one person is free on a day use ' +
    'calendar.check_availability. It returns no contact details, and it cannot ' +
    'change anyone.',
  tier: 'READ_ONLY',
  confirm: false,

  interfaceRef: 'IF-USR-ListUsers (users/service.ts listUsers())',
  approvalRef:
    APPROVED_2026_09_09_PLANNING +
    ' Registration note: name and role only; no email, phone, address or any special-category field.',

  args: FindTeamMemberArgs,
  permission: 'users:read',
  scopeCheck: 'none',

  invoke: async (args, actor) => {
    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') return refuseUnresolvedHotel(hotel);

    // 2026-12-09: this read `result.data` / `result.total` / `full_name`, none
    // of which listUsers returns (it returns `{ users, pagination }` with
    // first_name / last_name). Every call in production therefore came back
    // "Nobody matching ... is on the team" -- including on 2026-12-08, for a
    // checker who was on the team. The test mock had the same invented shape,
    // so the suite agreed with the bug.
    //
    // listUsers' `search` matches first_name, last_name OR email one field at
    // a time, so a full name ("Anna Braun") matches nothing. The longest word
    // goes to the server to narrow the page; the full name -- in any word
    // order, diacritics folded -- is matched here, the same way placement
    // resolves names, so "is X on the team" and "put X on Tuesday" agree.
    const longestWord = args.name
      ? args.name.split(/\s+/).sort((a, b) => b.length - a.length)[0]
      : undefined;
    const fetchPage = async (search?: string) =>
      (await userService.listUsers(
        {
          page: 1,
          limit: search ? 100 : ROSTER_LIMIT,
          hotel_id: hotel.hotelId,
          ...(search ? { search } : {}),
          ...(args.staff_type ? { role: args.staff_type } : {}),
        } as never,
        toServiceActor(actor)
      )) as { users?: Array<Record<string, unknown>>; pagination?: { total?: number } };

    const fullName = (r: Record<string, unknown>) =>
      `${String(r['first_name'] ?? '')} ${String(r['last_name'] ?? '')}`.trim() || t('planning.team.unnamed');

    const page = await fetchPage(longestWord);
    let rows = page.users ?? [];
    if (args.name) rows = rows.filter((r) => nameMatchesQuery(fullName(r), args.name!));
    const total = args.name ? rows.length : (page.pagination?.total ?? rows.length);
    rows = rows.slice(0, ROSTER_LIMIT);

    if (rows.length === 0) {
      if (!args.name) return refuse('NOT_FOUND', t('planning.roster.empty', { hotel: hotel.name }));
      // Offer who IS there, close to what was typed -- from the same scoped
      // roster, so nothing outside the caller's own team is disclosed.
      const roster = (await fetchPage()).users ?? [];
      const close = closeNamesTo(args.name, roster.map(fullName));
      return refuse(
        'NOT_FOUND',
        close.length > 0
          ? t('planning.roster.didYouMean', { name: args.name, hotel: hotel.name, close: close.join(', ') })
          : t('planning.roster.notFound', { name: args.name, hotel: hotel.name })
      );
    }

    return {
      hotel: hotel.name,
      total,
      // Name, role and onboarding state ONLY. The DTO carries email and more;
      // passing the row through would put contact details into a model's
      // context for a question that never asked for them.
      people: rows.map((r) => {
        const note = employmentNote(r);
        return {
          name: fullName(r),
          role: String(r['role'] ?? '').toLowerCase().replace('_', ' '),
          ...(note ? { note } : {}),
        };
      }),
    };
  },

  compress: (raw: unknown) => {
    const result = raw as
      | { hotel?: string; total?: number; people?: Array<{ name: string; role: string; note?: string }> }
      | null;
    if (!result) return { summary: t('planning.summary.nothingFound'), data: null };
    const refusal = asRefusal(result);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };

    const people = result.people ?? [];
    const capped =
      (result.total ?? 0) > people.length
        ? t('planning.roster.capped', { shown: people.length, total: result.total ?? 0 })
        : '';
    // Role shown in the person's language; the data keeps the English word.
    const roleWord = (role: string) => {
      const key = `planning.role.${role.replace(' ', '_')}`;
      return ['worker', 'checker', 'manager', 'regional_manager', 'admin'].includes(role.replace(' ', '_'))
        ? t(key as ReplyKey)
        : role;
    };

    return {
      summary:
        t('planning.roster.head', { total: result.total ?? 0, hotel: result.hotel ?? '' }) +
        `${capped} ` +
        people.map((p) => `${p.name} (${roleWord(p.role)}${p.note ? `, ${p.note}` : ''})`).join(', '),
      data: { hotel: result.hotel, total: result.total, people },
    };
  },
  maxResultTokens: 300,
});

/* ------------------------------------------------------------------ *
 * calendar.team_absences
 * ------------------------------------------------------------------ */

/**
 * WHO IS OFF -- the read that was missing, and whose absence was dangerous.
 *
 * FOUND 2026-09-10 by probing with the words managers actually use. Asked
 * "who called in sick", the assistant selected `calendar.mark_worker_absence`
 * and proposed `{worker_name: "Anna", kind: "SICK"}` -- inventing a worker and
 * offering to MARK HER SICK in answer to a question about who already was.
 * "wer ist heute krank" fared no better: `list_for_my_team` with
 * `status: CANCELLED`, which means nothing of the sort.
 *
 * Neither is really a model failure. The registry had exactly one
 * absence-shaped tool and it was a WRITE, so a question about absence had
 * nowhere correct to go. A manifest that offers only a write for a subject
 * people ask read questions about is a manifest that invites this, and no
 * amount of description tuning fixes it -- the missing capability has to
 * exist. The confirmation gate would have caught the write before it landed,
 * but "the safety net holds" is not the standard: the assistant should not
 * have been proposing it.
 *
 * `GET /calendar/absences` already existed, already restricted to
 * manager/RM/admin, and already resolves worker names. Nothing needed
 * building except the tool.
 */
const TeamAbsencesArgs = z
  .object({
    // Optional: "who is off" means today, and making a manager say so would
    // be worse than defaulting.
    from: isoDate.optional(),
    to: isoDate.optional(),
  })
  .strict()
  .refine((v) => (v.from == null) === (v.to == null), {
    message: 'from and to must be given together',
    path: ['to'],
  });

type TeamAbsencesArgs = z.infer<typeof TeamAbsencesArgs>;

const ABSENCE_LIMIT = 40;

export const teamAbsences = registerTool<TeamAbsencesArgs>({
  name: 'calendar.team_absences',
  description:
    'Show which of the team is OFF -- sick or on holiday. Use for "who called in ' +
    'sick?", "who is off today?", "is anyone away this week?", "wer ist heute ' +
    'krank?", "wer hat Urlaub?". Defaults to today; pass from and to as YYYY-MM-DD ' +
    'for another day or a period. Returns each absent person, whether it is sick ' +
    'leave or holiday, and the day.\n\n' +
    'This only READS. It never records anything -- to record that someone is off, ' +
    'use calendar.mark_worker_absence, and only when you are told they ARE off ' +
    'rather than asked who is.',
  tier: 'READ_ONLY',
  confirm: false,

  interfaceRef: 'IF-CAL-ListAbsences (calendar/service.ts listAbsences())',
  approvalRef:
    APPROVED_2026_09_09_PLANNING +
    ' Registration note: READ_ONLY over GET /calendar/absences, which is already manager/RM/admin only and scope-filtered in-service.',

  args: TeamAbsencesArgs,
  permission: 'staffing:read',
  scopeCheck: 'none',

  invoke: async (args, actor) => {
    const day = args.from ?? todayIso();
    const rows = await calendarService.listAbsences(
      { from: day, to: args.to ?? day },
      toServiceActor(actor)
    );
    return { from: day, to: args.to ?? day, rows: rows.slice(0, ABSENCE_LIMIT), total: rows.length };
  },

  compress: (raw: unknown) => {
    const result = raw as
      | {
          from?: string;
          to?: string;
          total?: number;
          rows?: Array<{ worker_name?: string | null; kind?: string; day?: string }>;
        }
      | null;
    if (!result) return { summary: t('planning.summary.nothingFound'), data: null };
    const refusal = asRefusal(result);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };

    const rows = result.rows ?? [];
    const sameDay = result.from === result.to;
    const period = sameDay
      ? t('planning.summary.onDay', { day: result.from ?? '' })
      : t('planning.absences.between', { from: result.from ?? '', to: result.to ?? '' });

    if (rows.length === 0) {
      return {
        summary: t('planning.absences.none', { period }),
        data: { from: result.from, to: result.to, count: 0 },
      };
    }

    const described = rows.map((r) => {
      const who = r.worker_name ?? t('planning.team.unnamed');
      const what = String(r.kind ?? '').toUpperCase() === 'VACATION' ? t('planning.absences.holiday') : t('planning.kind.sick');
      return sameDay ? `${who} (${what})` : `${who} (${what}, ${r.day})`;
    });

    const capped =
      (result.total ?? 0) > rows.length ? t('planning.absences.capped', { shown: rows.length, total: result.total ?? 0 }) : '';

    return {
      summary: t('planning.absences.list', { total: result.total ?? 0, period, capped, people: described.join(', ') }),
      // Deliberately no reason: why somebody is off is their business, and a
      // sick-leave reason is health data.
      data: { from: result.from, to: result.to, count: result.total },
    };
  },
  maxResultTokens: 300,
});

/* ------------------------------------------------------------------ *
 * attendance.correct_times
 * ------------------------------------------------------------------ */

/**
 * Interpret `day` + `HH:MM` as a Europe/Berlin wall-clock time.
 *
 * A manager saying "she left at 16:30" means half four in Frankfurt, not in
 * UTC. Building `new Date(\`${day}T${time}:00Z\`)` would store an instant one
 * or two hours out depending on the season, and that error lands directly in
 * paid minutes -- which is the one place on this platform where being an hour
 * wrong is not cosmetic.
 *
 * The offset is derived from the zone at that instant rather than assumed,
 * so it is right on both sides of the DST switch. The one case it cannot
 * resolve is a time inside the spring-forward gap (02:30 on the changeover
 * night does not exist); that lands on the hour after, which is the only
 * answer available and is a shift nobody works.
 */
export function berlinInstant(day: string, hhmm: string): Date {
  const asIfUtc = Date.parse(`${day}T${hhmm}:00Z`);

  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: CALENDAR_TIMEZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(asIfUtc))
      .map((p) => [p.type, p.value])
  ) as Record<string, string>;

  const shownAsUtc = Date.parse(
    `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`
  );

  // How far ahead of UTC the zone was at that instant.
  return new Date(asIfUtc - (shownAsUtc - asIfUtc));
}

/**
 * A MANAGER FIXING A TIMESHEET -- the capability held back until now, and the
 * reasons for holding it are what shape it.
 *
 * "I forgot to clock out yesterday" is among the commonest things a worker
 * says, and a worker CANNOT fix it: attendance `update()` forces server time
 * on the self branch and refuses an already-closed record, deliberately, to
 * stop time manipulation. Only a manager can, so until now the assistant's
 * only honest answer was "ask your manager" -- and the manager then had no way
 * to do it from here either.
 *
 * WHAT THIS DELIBERATELY DOES NOT EXPOSE, and this is the whole design. The
 * manager branch of `update()` also accepts `minutes_worked`, `minutes_late`
 * and `is_verified`. `minutes_worked` is a DIRECT WRITE OF PAID TIME, derived
 * from nothing: whoever sets it decides what a shift is worth. This tool
 * cannot set it. It sets the CLOCK TIMES, and the service recomputes minutes
 * from them -- so a correction is always a claim about when somebody arrived
 * or left, checkable against a roster, rather than a number typed into a pay
 * field. `is_verified` was excluded for the same reason (and attendance
 * verification itself was removed 2026-12-17): signing a timesheet
 * off is an act, not a correction.
 *
 * A REASON IS REQUIRED, unlike the HTTP route, which treats notes as
 * optional. Every correction here lands in `notes` and therefore in the
 * record a dispute would be argued from. A change to paid time with no
 * stated cause is exactly what an audit cannot evaluate later, and the
 * assistant is the one path where the person making the change is not
 * looking at the timesheet while they do it.
 *
 * `confirm: true` and HIGH_RISK_WRITE: the manager sees the resolved worker,
 * the day, and the exact times before anything is written.
 */
const CorrectTimesArgs = z
  .object({
    worker_name: z.string().trim().min(2).max(80),
    day: isoDate,
    // HH:MM, 24-hour. At least one is required (refined below).
    check_in: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be HH:MM').optional(),
    check_out: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be HH:MM').optional(),
    reason: z.string().trim().min(3).max(200),
    hotel_name: z.string().trim().min(2).max(120).optional(),
  })
  .strict()
  .refine((v) => Boolean(v.check_in || v.check_out), {
    message: 'give a check_in time, a check_out time, or both',
    path: ['check_out'],
  });

type CorrectTimesArgs = z.infer<typeof CorrectTimesArgs>;

export const correctTimes = registerTool<CorrectTimesArgs>({
  name: 'attendance.correct_times',
  description:
    "Correct or fill in the clock-in or clock-out time on one of the manager's OWN staff members' " +
    'timesheets, for today or a past day. Use when you are told a time was missed or is wrong: ' +
    '"Anna forgot to clock out yesterday, she left at 16:30", "Tomasz actually ' +
    'started at 07:00 on Monday", "Parveen\'s phone died, she started at 07:00 today", ' +
    '"korrigiere Annas Stempelzeit". Give the worker\'s ' +
    'name, the day as YYYY-MM-DD, the times as HH:MM, and a short reason. Returns ' +
    'the corrected times and the hours they now add up to.\n\n' +
    'ALWAYS ask for the actual time and the reason if you were not given them -- ' +
    'never guess either. This changes what someone is PAID. It cannot set hours or ' +
    'mark a timesheet verified; it sets the clock times and the hours are ' +
    'recalculated from them. A worker cannot use this on their own record: they ' +
    'clock out with attendance.check_out, and only for today.',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,

  interfaceRef: 'IF-ATT-Update (attendance/service.ts update())',
  approvalRef:
    APPROVED_2026_09_09_PLANNING +
    ' Registration note: manager-scoped correction of clock TIMES only; minutes_worked, minutes_late and is_verified are deliberately not exposed, and a reason is mandatory.',

  args: CorrectTimesArgs,
  // The PATCH route enforces no token -- it is shared with a worker's own
  // check-out, and the service's role branch is the real gate. `staffing:write`
  // is the closest capability this caller must already hold (manager, RM and
  // admin only; no worker has it), and it is route-checked elsewhere, so this
  // names a real permission rather than inventing one.
  permission: 'staffing:write',
  scopeCheck: 'none',

  invoke: async (args, actor) => {
    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') return refuseUnresolvedHotel(hotel);

    const resolved = await resolveWorkerReference(args.worker_name, actor, hotel.hotelId);
    if (resolved.status !== 'RESOLVED') return refuseUnresolved(resolved);

    const serviceActor = toServiceActor(actor);

    // The record is found from the roster, never named by the caller: an
    // attendance id is not something a manager has or should supply.
    const { data } = await attendanceService.list(
      { worker_id: resolved.workerId, from: args.day, to: args.day, page: 1, per_page: 5 } as never,
      serviceActor
    );

    const rows = (data ?? []) as Array<{ id: string }>;
    if (rows.length === 0) {
      return refuse(
        'NOT_FOUND',
        t('planning.times.noRecord', { worker: resolved.fullName, day: args.day })
      );
    }
    if (rows.length > 1) {
      return refuse(
        'AMBIGUOUS',
        t('planning.times.several', { worker: resolved.fullName, day: args.day })
      );
    }

    const updated = await attendanceService.update(
      rows[0]!.id,
      {
        ...(args.check_in ? { check_in_at: berlinInstant(args.day, args.check_in).toISOString() } : {}),
        ...(args.check_out ? { check_out_at: berlinInstant(args.day, args.check_out).toISOString() } : {}),
        // The reason travels into the record itself, attributed, so a dispute
        // is argued from the timesheet rather than from memory.
        notes: `Corrected via assistant: ${args.reason}`,
      } as never,
      serviceActor.userId,
      serviceActor.role,
      serviceActor.scope ?? null
    );

    return { worker: resolved.fullName, day: args.day, attendance: updated };
  },

  compress: (raw: unknown) => {
    const result = raw as
      | {
          worker?: string;
          day?: string;
          attendance?: { check_in_at?: string | null; check_out_at?: string | null; minutes_worked?: number | null };
        }
      | null;
    if (!result) return { summary: t('planning.common.nothingChangedPlain'), data: null };
    const refusal = asRefusal(result);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };

    const hhmm = (iso?: string | null) =>
      iso
        ? new Intl.DateTimeFormat('en-GB', {
            timeZone: CALENDAR_TIMEZONE,
            hourCycle: 'h23',
            hour: '2-digit',
            minute: '2-digit',
          }).format(new Date(iso))
        : null;

    const minutes = result.attendance?.minutes_worked ?? null;
    const hours = typeof minutes === 'number' ? Math.round((minutes / 60) * 10) / 10 : null;

    return {
      summary:
        t('planning.times.done', {
          worker: result.worker ?? '',
          day: result.day ?? '',
          in: hhmm(result.attendance?.check_in_at) ?? t('planning.times.noIn'),
          out: hhmm(result.attendance?.check_out_at) ?? t('planning.times.noOut'),
          hours: hours !== null ? t('planning.times.hours', { hours }) : '',
        }),
      data: {
        worker: result.worker,
        day: result.day,
        // Times shown back in Berlin, the way they were given.
        check_in: hhmm(result.attendance?.check_in_at),
        check_out: hhmm(result.attendance?.check_out_at),
        hours,
      },
    };
  },
  maxResultTokens: 120,
});

/* ------------------------------------------------------------------ *
 * assignments.move_shift
 * ------------------------------------------------------------------ */

/**
 * MOVING A SHIFT TO ANOTHER DAY -- a capability the platform has had all
 * along and the assistant could not reach.
 *
 * FOUND BY PROBING with the words a manager uses. "move anna to tomorrow"
 * routed to `assignments.place_worker`, which ADDS a placement: the manager
 * would have been told the shift was moved while the original day still had
 * one, or -- because a worker may hold only one active assignment per day
 * (TRULE-006, backed by a unique index) -- watched it fail for a reason that
 * has nothing to do with what they asked. Either way "move" is not "place",
 * and the registry offered only the second.
 *
 * `PATCH /assignments/calendar-entries/:id/move` already does exactly this,
 * is already restricted to admin/manager/RM, and re-checks hotel scope
 * itself. Nothing needed building except the tool.
 *
 * DAY ONLY, because that is what the endpoint does: "the hotel and worker on
 * a CalendarEntry never change via this endpoint (product decision,
 * 2026-08-05); moving to a different hotel means cancelling and re-placing".
 * The description says so rather than letting a manager discover it.
 *
 * THE SOURCE DAY IS OPTIONAL, and the refusal when it is missing is the
 * interesting part. "Move Anna to tomorrow" does not say which shift, so:
 * exactly one upcoming placement is unambiguous and gets moved; none is a
 * plain refusal; several is a refusal that LISTS the days, because choosing
 * one for them would silently move the wrong shift and nothing downstream
 * would notice.
 */
const MoveShiftArgs = z
  .object({
    worker_name: z.string().trim().min(2).max(80),
    to_day: isoDate,
    /** Which shift to move, when the worker has more than one coming up. */
    from_day: isoDate.optional(),
    hotel_name: z.string().trim().min(2).max(120).optional(),
  })
  .strict()
  .refine((v) => v.from_day !== v.to_day, {
    message: 'the shift is already on that day',
    path: ['to_day'],
  });

type MoveShiftArgs = z.infer<typeof MoveShiftArgs>;

/** How far ahead to look for "their shift" when no day was named. */
const MOVE_LOOKAHEAD_DAYS = 60;

export const moveShift = registerTool<MoveShiftArgs>({
  name: 'assignments.move_shift',
  description:
    "Move one of the manager's OWN staff members' (worker or checker) existing shifts to a different day. " +
    'Use when you are asked to MOVE or RESCHEDULE someone who is already on the ' +
    'calendar plan: "move Anna to tomorrow", "push Tomasz\'s Friday shift to Saturday", ' +
    '"verschiebe Marias Schicht auf Montag". Give the worker\'s name and the new ' +
    'day as YYYY-MM-DD; add from_day when they have more than one shift coming ' +
    'up. Returns the day the shift moved from and to.\n\n' +
    'This MOVES an existing shift, leaving nothing on the old day. To put ' +
    'somebody on the rota who is not on it yet, use assignments.place_many ' +
    'instead. It cannot move a shift to a different hotel -- that means ' +
    'cancelling it and placing them again, which is done in the app.',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,

  interfaceRef: 'IF-ASG-MoveCalendarEntry (assignments/service.ts moveCalendarEntry())',
  approvalRef:
    APPROVED_2026_09_09_PLANNING +
    ' Registration note: moves an existing in-scope placement between days; cannot change hotel or worker, and refuses rather than choose when several shifts could be meant.',

  args: MoveShiftArgs,
  permission: 'staffing:write',
  scopeCheck: 'none',

  invoke: async (args, actor) => {
    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') return refuseUnresolvedHotel(hotel);

    const resolved = await resolveWorkerReference(args.worker_name, actor, hotel.hotelId);
    if (resolved.status !== 'RESOLVED') return refuseUnresolved(resolved);

    const serviceActor = toServiceActor(actor);
    const today = todayIso();

    // The window is bounded rather than open-ended: "their shift" means one
    // that has not happened yet, and an unbounded query would also drag in
    // last spring's.
    const from = args.from_day ?? today;
    const to =
      args.from_day ??
      new Date(Date.parse(`${today}T12:00:00Z`) + MOVE_LOOKAHEAD_DAYS * 86_400_000)
        .toISOString()
        .slice(0, 10);

    const { data } = await assignmentService.listCalendarEntries(
      { worker_id: resolved.workerId, hotel_id: hotel.hotelId, from, to, page: 1, per_page: 50 } as never,
      serviceActor
    );

    // Cancelled placements are still rows; moving one would resurrect a shift
    // nobody is coming to.
    const live = ((data ?? []) as Array<{ id: string; day: string; assignment_status?: string }>)
      .filter((e) => e.assignment_status !== 'CANCELLED' && e.assignment_status !== 'REASSIGNED')
      .filter((e) => e.day?.slice(0, 10) !== args.to_day);

    if (live.length === 0) {
      return refuse(
        'NOT_FOUND',
        args.from_day
          ? t('planning.move.noShiftOn', { worker: resolved.fullName, day: args.from_day })
          : t('planning.move.noUpcoming', { worker: resolved.fullName })
      );
    }

    if (live.length > 1) {
      const days = live
        .map((e) => e.day.slice(0, 10))
        .sort()
        .join(', ');
      return refuse(
        'AMBIGUOUS',
        t('planning.move.whichDay', { worker: resolved.fullName, days })
      );
    }

    const entry = live[0]!;
    const moved = await assignmentService.moveCalendarEntry(
      entry.id,
      { day: args.to_day },
      serviceActor
    );

    return {
      worker: resolved.fullName,
      from_day: entry.day.slice(0, 10),
      to_day: args.to_day,
      hotel: hotel.name,
      result: moved,
    };
  },

  compress: (raw: unknown) => {
    const result = raw as
      | { worker?: string; from_day?: string; to_day?: string; hotel?: string }
      | null;
    if (!result) return { summary: t('planning.move.nothing'), data: null };
    const refusal = asRefusal(result);
    if (refusal) return { summary: refusal.message, data: { refusal_code: refusal.code } };

    return {
      summary:
        t('planning.move.done', {
          worker: result.worker ?? '',
          hotel: result.hotel ?? '',
          from: result.from_day ?? '',
          to: result.to_day ?? '',
        }),
      data: {
        worker: result.worker,
        from_day: result.from_day,
        to_day: result.to_day,
      },
    };
  },
  maxResultTokens: 100,
});

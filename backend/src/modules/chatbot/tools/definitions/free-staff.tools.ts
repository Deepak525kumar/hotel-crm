import { z } from 'zod';
import { UserRole } from '@prisma/client';
import { isoDate } from '../schema-primitives.js';
import { SKILLS, SKILL_TAG, freeStaffFor, shuffle } from '../free-staff-pick.js';

export { freeStaffFor };
import { todayInCalendarTimezone } from '../../../../lib/utils.js';
import { describeUnresolvedHotel, resolveHotelReference } from '../worker-reference.js';
import { unresolvedOptions } from '../name-match.js';
import { placeManyOnCalendar } from './self-service.tools.js';
import { registerTool } from '../registry.js';
import { refuse } from '../tool-errors.js';
import { t, type ReplyKey } from '../../i18n/replies.js';
import { APPROVED_2026_12_11_FILL_WITH_FREE_STAFF } from '../approvals.js';

/**
 * "3 CLEANERS AT EAST ON WEDNESDAY" -- AND NO NAMES.
 *
 * Owner request, 2026-12-11: when a manager asks for a NUMBER of people
 * rather than naming them, the assistant should offer to pick them -- free
 * staff of the right kind from the hotel's group, not on leave that day,
 * chosen at random -- with a plain yes/no, and take names instead if the
 * manager would rather choose.
 *
 * THE QUESTION IS THE CONFIRMATION. The picking happens in `prepare`, before
 * anything is asked, so the yes/no the person answers already names who will
 * be placed:
 *
 *     By "east" I take it you mean Hollyday IN East.
 *     Pick free staff and put them on the schedule:
 *       Hotel: Hollyday IN East
 *       Day: 2026-12-17
 *       Count: 3
 *       Picked (free that day): Anna K, Tomasz B, Maria S
 *     Yes puts them on. If you would rather choose, tap No and tell me the names.
 *
 * Two alternatives were rejected. Asking "shall I pick?" first and picking on
 * "yes" would mean a second confirmation to show the names -- two taps where
 * the owner asked for one -- or placing people nobody was shown. And letting
 * the model choose names would let it invent who is free. The model supplies
 * only hotel, day, count and kind; it cannot choose the people. Any `picked`
 * it sends is discarded and recomputed.
 *
 * "FREE" means what placement itself would accept, so the pick never offers
 * someone the write would then refuse: ACTIVE in the hotel's group with the
 * right role, an active account, eligible at this hotel (group and
 * blocklist, `isWorkerEligibleForHotel` -- the same check `placeOnCalendar`
 * makes), no live shift anywhere that day, and no absence of any kind that
 * day. People who share a full name with someone else on the roster are
 * skipped: the write resolves by name, and a name two people answer to would
 * refuse the whole batch as ambiguous.
 *
 * EXECUTION is `assignments.place_many`'s own invoke, unchanged, so every
 * check the owning service makes still runs against the state at the moment
 * of the Yes -- someone booked elsewhere in between is reported, not
 * double-booked.
 */

const MAX_PICK = 10;

const FillArgs = z
  .object({
    hotel_name: z.string().trim().min(2).max(120).optional(),
    day: isoDate,
    count: z.number().int().min(1).max(MAX_PICK),
    staff_type: z.enum(['worker', 'checker']).optional(),
    skill: z.enum(SKILLS).optional(),
    // Filled by `prepare`, never by the model: whatever arrives here is
    // replaced before the confirmation is shown.
    picked: z.array(z.string().trim().min(2).max(80)).max(MAX_PICK).optional(),
  })
  .strict();

type FillArgs = z.infer<typeof FillArgs>;

function kindWord(args: Pick<FillArgs, 'staff_type' | 'skill'>, plural: boolean, skillApplied: boolean): string {
  // In the turn's language (D24): planning.staff.<kind>One / <kind>Other.
  const kind = skillApplied && args.skill ? args.skill : args.staff_type === 'checker' ? 'checker' : 'worker';
  return t(`planning.staff.${kind}${plural ? 'Other' : 'One'}` as ReplyKey);
}

/**
 * The third choice beside Yes and No: "open a job request instead" (owner,
 * 2026-12-11). A job request is offered to staff, who accept it themselves,
 * instead of the system choosing people. Sent as an ordinary message when
 * tapped, so it routes to job_requests.create_broadcast like any typed
 * request -- which asks for the shift times it needs and has its own
 * confirmation. Kept within the 60-character chip limit (suggestions.ts):
 * the hotel is dropped from the text before the request becomes unusable,
 * because the conversation already names it.
 */
export function jobRequestChoice(args: Pick<FillArgs, 'hotel_name' | 'day' | 'count' | 'staff_type' | 'skill'>): string {
  const what = `${args.count} ${kindWord(args, args.count !== 1, args.skill !== undefined)}`;
  const full = t('planning.fill.jobRequestAt', { what, hotel: args.hotel_name ?? t('planning.fill.thisHotel'), day: args.day });
  return full.length <= 60 ? full : t('planning.fill.jobRequest', { what, day: args.day });
}

export const fillWithFreeStaff = registerTool<FillArgs>({
  name: 'assignments.fill_with_free_staff',
  description:
    'Put a NUMBER of staff on the calendar plan at a hotel for one day, picked by the system. Use when the ' +
    'manager gives a count but NO names, e.g. "put 3 cleaners at East on Wednesday" or "assign 2 workers to ' +
    'the Adler tomorrow". Not for a job request with shift times that staff accept themselves -- that is ' +
    'job_requests.create_broadcast. The system ' +
    'picks free staff itself and shows who before anything changes. Give hotel_name, day (YYYY-MM-DD), count, ' +
    'staff_type (worker, the default, or checker) and skill if one was named (cleaner, waiter, ' +
    'kitchen_dishwasher, public_service). If the manager names the people, use assignments.place_many instead.',
  tier: 'HIGH_RISK_WRITE',
  confirm: true,

  interfaceRef:
    'IF-ASG-PlaceOnCalendar (assignments/service.ts placeOnCalendar(), per picked person, through assignments.place_many)',
  // 2026-12-14: "assign 3 workers on Friday" is place_many with a count.
  mergedInto: 'assignments.place_many',
  approvalRef:
    APPROVED_2026_12_11_FILL_WITH_FREE_STAFF +
    ' Registration note: at most 10 people for one hotel-day; picks only free, eligible staff in the ' +
    "hotel's own group; executes through place_many's invoke, so every placement check repeats at Yes.",

  args: FillArgs,
  permission: 'staffing:write',
  scopeCheck: 'none',

  confirmFooter: () => t('planning.fill.confirmFooter'),
  afterDecline: () => t('planning.fill.afterDecline'),
  confirmAlternatives: (args) => [jobRequestChoice(args)],

  prepare: async (args, actor) => {
    if (args.day < todayInCalendarTimezone()) {
      return refuse('NOT_FOUND', t('planning.common.dayInPast', { day: args.day }));
    }

    // Scope-checked: a manager can only name a hotel they cover.
    const hotel = await resolveHotelReference(args.hotel_name, actor);
    if (hotel.status !== 'RESOLVED') {
      return {
        ...refuse(hotel.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : 'NOT_FOUND', describeUnresolvedHotel(hotel)),
        options: unresolvedOptions(hotel),
      };
    }

    const role = args.staff_type === 'checker' ? UserRole.CHECKER : UserRole.WORKER;
    const { groupName, free, skillApplied } = await freeStaffFor({
      hotelId: hotel.hotelId,
      day: args.day,
      role,
      skill: args.skill ? SKILL_TAG[args.skill] : undefined,
    });
    const where = groupName ? t('planning.fill.inGroup', { group: groupName }) : t('planning.fill.forHotel', { hotel: hotel.name });

    const jobRequest = jobRequestChoice({ ...args, hotel_name: hotel.name });
    if (free.length === 0) {
      return {
        ...refuse(
          'NOT_FOUND',
          t('planning.fill.noneFree', { kind: kindWord(args, true, skillApplied), where, day: args.day })
        ),
        options: [jobRequest],
      };
    }
    if (free.length < args.count) {
      // Not a partial pick: the person asked for a number, and quietly
      // delivering fewer would leave the hotel short with a "done" on screen.
      const word = free.length === 1 ? kindWord(args, false, skillApplied) : kindWord(args, true, skillApplied);
      return {
        ...refuse(
          'NOT_FOUND',
          t(free.length === 1 ? 'planning.fill.onlySomeFreeOne' : 'planning.fill.onlySomeFreeOther', {
            free: free.length,
            kind: word,
            where,
            day: args.day,
            count: args.count,
            names: free.join(', '),
          })
        ),
        options: [jobRequest],
      };
    }

    return {
      args: {
        hotel_name: hotel.name,
        day: args.day,
        count: args.count,
        ...(args.staff_type ? { staff_type: args.staff_type } : {}),
        ...(skillApplied && args.skill ? { skill: args.skill } : {}),
        picked: shuffle(free).slice(0, args.count),
      },
    };
  },

  invoke: async (args, actor) => {
    if (!args.picked || args.picked.length === 0) {
      // Unreachable through the orchestrator, which always prepares first.
      return { ...refuse('NOT_FOUND', t('planning.fill.nobodyPicked')), placed: [] };
    }
    return placeManyOnCalendar.invoke(
      { hotel_name: args.hotel_name, placements: args.picked.map((worker_name) => ({ worker_name, day: args.day })) },
      actor
    );
  },

  compress: placeManyOnCalendar.compress,
  maxResultTokens: 1200,
});

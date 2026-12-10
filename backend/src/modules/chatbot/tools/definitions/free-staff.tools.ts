import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { SkillTag, UserRole } from '@prisma/client';
import { isoDate } from '../schema-primitives.js';
import { getPrisma } from '../../../../lib/db.js';
import { isWorkerEligibleForHotel } from '../../../../lib/roster-scope.js';
import { todayInCalendarTimezone } from '../../../../lib/utils.js';
import { describeUnresolvedHotel, resolveHotelReference } from '../worker-reference.js';
import { unresolvedOptions } from '../name-match.js';
import { placeManyOnCalendar } from './self-service.tools.js';
import { registerTool } from '../registry.js';
import { refuse } from '../tool-errors.js';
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

const SKILLS = ['cleaner', 'public_service', 'kitchen_dishwasher', 'waiter'] as const;
const SKILL_TAG: Record<(typeof SKILLS)[number], SkillTag> = {
  cleaner: SkillTag.CLEANER,
  public_service: SkillTag.PUBLIC_SERVICE,
  kitchen_dishwasher: SkillTag.KITCHEN_DISHWASHER,
  waiter: SkillTag.WAITER,
};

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

const LIVE_STATUSES = ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'] as const;

/** Unbiased Fisher-Yates with a CSPRNG -- "random" should not mean "first in the table". */
function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Free staff for one hotel-day, as full names. Exported for tests. */
export async function freeStaffFor(params: {
  hotelId: string;
  day: string;
  role: UserRole;
  skill?: SkillTag;
}): Promise<{ groupName: string | null; free: string[]; skillApplied: boolean }> {
  const prisma = getPrisma();
  const hotel = await prisma.hotel.findUnique({
    where: { id: params.hotelId },
    select: { hotel_group_id: true, hotel_group: { select: { name: true } } },
  });
  if (!hotel?.hotel_group_id) return { groupName: null, free: [], skillApplied: false };

  const records = await prisma.employmentRecord.findMany({
    where: {
      hotel_group_id: hotel.hotel_group_id,
      status: 'ACTIVE',
      deleted_at: null,
      user: { role: params.role, is_active: true, deleted_at: null },
    },
    select: {
      user_id: true,
      skills: true,
      user: { select: { first_name: true, last_name: true } },
    },
  });

  // A skill narrows only where skills are actually recorded. Skill tags are
  // optional on the employment form; a group where nobody has any would
  // otherwise answer "no free cleaners" about a full roster of cleaners.
  const skillApplied =
    params.skill !== undefined && records.some((r) => (r.skills ?? []).length > 0);
  const pool = skillApplied ? records.filter((r) => r.skills.includes(params.skill!)) : records;
  if (pool.length === 0) return { groupName: hotel.hotel_group?.name ?? null, free: [], skillApplied };

  const dayDate = new Date(`${params.day}T00:00:00.000Z`);
  const ids = pool.map((r) => r.user_id);
  const [busy, away] = await Promise.all([
    prisma.workerAssignment.findMany({
      where: { worker_id: { in: ids }, day: dayDate, status: { in: [...LIVE_STATUSES] } },
      select: { worker_id: true },
    }),
    // ANY absence, not only the blocking kinds: "not on leave that day" was
    // the owner's words, and an automatic pick should not be the one to test
    // whether a kind of absence blocks.
    prisma.calendarAbsence.findMany({
      where: { worker_id: { in: ids }, day: dayDate },
      select: { worker_id: true },
    }),
  ]);
  const unavailable = new Set([...busy.map((b) => b.worker_id), ...away.map((a) => a.worker_id)]);

  const fullName = (r: (typeof records)[number]) => `${r.user.first_name} ${r.user.last_name}`.trim();
  // Counted over the WHOLE roster, not the pool: a namesake who is busy or
  // lacks the skill still makes the name ambiguous to the resolver.
  const nameCount = new Map<string, number>();
  for (const r of records) nameCount.set(fullName(r).toLowerCase(), (nameCount.get(fullName(r).toLowerCase()) ?? 0) + 1);

  const free: string[] = [];
  for (const r of pool) {
    if (unavailable.has(r.user_id)) continue;
    if ((nameCount.get(fullName(r).toLowerCase()) ?? 0) > 1) continue;
    if (!(await isWorkerEligibleForHotel(r.user_id, params.hotelId))) continue;
    free.push(fullName(r));
  }
  return { groupName: hotel.hotel_group?.name ?? null, free, skillApplied };
}

function kindWord(args: Pick<FillArgs, 'staff_type' | 'skill'>, plural: boolean, skillApplied: boolean): string {
  if (skillApplied && args.skill) {
    const word = args.skill.replace(/_/g, ' ');
    return plural ? `${word}s` : word;
  }
  return args.staff_type === 'checker' ? (plural ? 'checkers' : 'checker') : plural ? 'workers' : 'worker';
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
  const full = `Open a job request for ${what} at ${args.hotel_name ?? 'this hotel'} on ${args.day}`;
  return full.length <= 60 ? full : `Open a job request for ${what} on ${args.day}`;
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
  approvalRef:
    APPROVED_2026_12_11_FILL_WITH_FREE_STAFF +
    ' Registration note: at most 10 people for one hotel-day; picks only free, eligible staff in the ' +
    "hotel's own group; executes through place_many's invoke, so every placement check repeats at Yes.",

  args: FillArgs,
  permission: 'staffing:write',
  scopeCheck: 'none',

  confirmFooter:
    'Nothing has been changed yet. Yes puts them on. If you would rather choose, tap No and tell me the ' +
    'names -- or open a job request instead.',
  afterDecline: 'Who should I put on instead? Tell me the names, or ask me to open a job request.',
  confirmAlternatives: (args) => [jobRequestChoice(args)],

  prepare: async (args, actor) => {
    if (args.day < todayInCalendarTimezone()) {
      return refuse('NOT_FOUND', `${args.day} is in the past, so nobody can be put on that day.`);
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
    const where = groupName ? `in ${groupName}` : `for ${hotel.name}`;

    const jobRequest = jobRequestChoice({ ...args, hotel_name: hotel.name });
    if (free.length === 0) {
      return {
        ...refuse(
          'NOT_FOUND',
          `No ${kindWord(args, true, skillApplied)} ${where} are free on ${args.day} -- everyone is already ` +
            'on a shift or away that day. I can open a job request instead, or tell me names if you want someone moved.'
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
          `Only ${free.length} ${word} ${where} ${free.length === 1 ? 'is' : 'are'} free on ${args.day}, not ` +
            `${args.count}: ${free.join(', ')}. Ask for ${free.length} instead, tell me who else to use, or ` +
            'open a job request for the rest.'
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
      return { ...refuse('NOT_FOUND', 'Nobody was picked, so nothing was changed.'), placed: [] };
    }
    return placeManyOnCalendar.invoke(
      { hotel_name: args.hotel_name, placements: args.picked.map((worker_name) => ({ worker_name, day: args.day })) },
      actor
    );
  },

  compress: placeManyOnCalendar.compress,
  maxResultTokens: 1200,
});

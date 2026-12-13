import { randomInt } from 'node:crypto';
import { SkillTag, UserRole } from '@prisma/client';
import { getPrisma } from '../../../lib/db.js';
import { isWorkerEligibleForHotel } from '../../../lib/roster-scope.js';

/**
 * Who is free to be put on a hotel-day. Moved out of free-staff.tools.ts on
 * 2026-12-14 when assignments.place_many took over picking free staff
 * ("assign all workers on Monday"), so both tool files can use it without
 * importing each other. The rules are unchanged; see free-staff.tools.ts.
 */

export const SKILLS = ['cleaner', 'public_service', 'kitchen_dishwasher', 'waiter'] as const;
export const SKILL_TAG: Record<(typeof SKILLS)[number], SkillTag> = {
  cleaner: SkillTag.CLEANER,
  public_service: SkillTag.PUBLIC_SERVICE,
  kitchen_dishwasher: SkillTag.KITCHEN_DISHWASHER,
  waiter: SkillTag.WAITER,
};

const LIVE_STATUSES = ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'] as const;

/** Unbiased Fisher-Yates with a CSPRNG -- "random" should not mean "first in the table". */
export function shuffle<T>(items: T[]): T[] {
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


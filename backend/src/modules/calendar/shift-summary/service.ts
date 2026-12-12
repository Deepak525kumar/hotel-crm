import { z } from 'zod';
import { RoomOccupancy } from '@prisma/client';
import { getPrisma } from '../../../lib/db.js';
import { ValidationError } from '../../../lib/errors.js';

export const dailyShiftSummarySchema = z.object({
  total_rooms: z.number().int().min(0),
  stay_over_rooms: z.number().int().min(0),
  checkout_rooms: z.number().int().min(0),
  total_people_working: z.number().int().min(0),
  notes: z.string().optional().nullable(),
});

export type DailyShiftSummaryPayload = z.infer<typeof dailyShiftSummarySchema>;

/**
 * Where a day's numbers came from:
 *  - `room_board`: rooms counted from that day's saved occupancy (ADR-076);
 *  - `manual`:     typed into the summary by a manager (hotels not yet on the board);
 *  - `none`:       nothing typed and no occupancy saved -- the room counts are 0
 *                  because nobody has said, not because nothing needs cleaning.
 * People working are ALWAYS counted from the day's shifts.
 */
export type RoomsSource = 'room_board' | 'manual' | 'none';

export interface DailyShiftSummaryView {
  id: string | null;
  hotel_id: string;
  date: Date;
  total_rooms: number;
  stay_over_rooms: number;
  checkout_rooms: number;
  total_people_working: number;
  notes: string | null;
  rooms_source: RoomsSource;
  people_source: 'shifts';
  created_by_id: string | null;
  updated_by_id: string | null;
  created_at: Date | null;
  updated_at: Date | null;
}

// Shifts that mean a person is (or was) actually working that day. A
// CANCELLED or never-confirmed placement is not someone on the floor.
const WORKING = ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'] as const;
const CHECKOUT = new Set<RoomOccupancy>([RoomOccupancy.DEPARTURE, RoomOccupancy.DEPARTURE_ARRIVAL]);
const MAX_RANGE_DAYS = 93;

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The calendar's daily shift summary, CONNECTED TO THE ROOM BOARD
 * (owner, 2026-12-13).
 *
 * Until now every number here was typed by hand each day -- rooms, stayovers,
 * checkouts and even the headcount -- while the same facts already sat in
 * the database: the board's saved occupancy, and the shifts. The owner asked
 * for the summary to come from the room system and for the workers to be
 * read from the database, updated every day by itself.
 *
 * So the counts are DERIVED ON READ, not copied by a nightly job: whatever
 * the manager saves on the board (web, app or Orla) is in the summary the
 * next time anyone looks, with nothing to fall out of date and no job to
 * fail silently at 3 a.m. The owner's definitions:
 *   checkout_rooms  = departures + departure/arrival rooms
 *   stay_over_rooms = stayovers
 *   total_rooms     = checkout + stayover, i.e. the rooms to clean
 *   total_people_working = distinct staff on a CONFIRMED / IN_PROGRESS /
 *                          COMPLETED shift at the hotel that day
 *
 * The stored row is kept for what only a person knows -- the notes -- and as
 * the source of the room counts for a hotel that has no occupancy saved that
 * day (not yet on the board). It is never overwritten by the derivation, so
 * turning the board off would bring the typed numbers back untouched.
 */
export class ShiftSummaryService {
  async getSummariesByDateRange(hotel_id: string, start_date: Date, end_date: Date): Promise<DailyShiftSummaryView[]> {
    const prisma = getPrisma();
    const span = Math.round((end_date.getTime() - start_date.getTime()) / 86_400_000);
    if (span < 0) return [];
    if (span > MAX_RANGE_DAYS) throw new ValidationError(`At most ${MAX_RANGE_DAYS} days at a time`);
    const range = { gte: start_date, lte: end_date };

    const [rows, occupancy, shifts] = await Promise.all([
      prisma.dailyShiftSummary.findMany({ where: { hotel_id, date: range }, orderBy: { date: 'asc' } }),
      prisma.roomDay.groupBy({
        by: ['day', 'occupancy'],
        where: { hotel_id, day: range, occupancy: { in: Object.values(RoomOccupancy) }, room: { active: true } },
        _count: { _all: true },
      }),
      prisma.workerAssignment.findMany({
        where: { hotel_id, day: range, status: { in: [...WORKING] } },
        select: { day: true, worker_id: true },
        distinct: ['day', 'worker_id'],
      }),
    ]);

    const board = new Map<string, { checkout: number; stay: number }>();
    for (const g of occupancy as unknown as Array<{ day: Date; occupancy: RoomOccupancy | null; _count: { _all: number } }>) {
      const k = dayKey(g.day);
      const cur = board.get(k) ?? { checkout: 0, stay: 0 };
      if (g.occupancy && CHECKOUT.has(g.occupancy)) cur.checkout += g._count._all;
      if (g.occupancy === RoomOccupancy.STAYOVER) cur.stay += g._count._all;
      board.set(k, cur);
    }
    const people = new Map<string, number>();
    for (const s of shifts) people.set(dayKey(s.day), (people.get(dayKey(s.day)) ?? 0) + 1);
    const stored = new Map(rows.map((r) => [dayKey(r.date), r]));

    const days = new Set([...board.keys(), ...people.keys(), ...stored.keys()]);
    return [...days].sort().map((k) => {
      const row = stored.get(k);
      const b = board.get(k);
      const rooms = b
        ? { checkout_rooms: b.checkout, stay_over_rooms: b.stay, total_rooms: b.checkout + b.stay, rooms_source: 'room_board' as const }
        : row
          ? { checkout_rooms: row.checkout_rooms, stay_over_rooms: row.stay_over_rooms, total_rooms: row.total_rooms, rooms_source: 'manual' as const }
          : { checkout_rooms: 0, stay_over_rooms: 0, total_rooms: 0, rooms_source: 'none' as const };
      return {
        id: row?.id ?? null,
        hotel_id,
        date: new Date(`${k}T00:00:00.000Z`),
        ...rooms,
        total_people_working: people.get(k) ?? 0,
        people_source: 'shifts' as const,
        notes: row?.notes ?? null,
        created_by_id: row?.created_by_id ?? null,
        updated_by_id: row?.updated_by_id ?? null,
        created_at: row?.created_at ?? null,
        updated_at: row?.updated_at ?? null,
      };
    });
  }

  /**
   * Saves what a manager typed. The typed room counts stay the source only
   * where the board has nothing for that day; the headcount is stored as
   * typed but always READ from the shifts. Returns the day as it will be
   * shown, so the caller sees the numbers that actually apply.
   */
  async upsertSummary(
    hotel_id: string,
    date: Date,
    payload: DailyShiftSummaryPayload,
    actor_id: string
  ): Promise<DailyShiftSummaryView> {
    const prisma = getPrisma();
    // Only what the manager actually typed is stored. Both clients fill their
    // form from the DERIVED view (board rooms, shift headcount) and post every
    // field back, so writing the payload whole replaced the typed counts with
    // derived ones on a notes-only save -- and once the board day was cleared
    // the copied numbers reappeared labelled "manual" (review F-1, 2026-12-13).
    // So: the headcount is never written on update (always derived), and the
    // room counts are left alone while the board has occupancy for that day.
    const boardHasDay =
      (await prisma.roomDay.count({
        where: { hotel_id, day: date, occupancy: { in: Object.values(RoomOccupancy) }, room: { active: true } },
      })) > 0;
    const { total_people_working, total_rooms, stay_over_rooms, checkout_rooms, notes } = payload;
    const rooms = boardHasDay ? {} : { total_rooms, stay_over_rooms, checkout_rooms };
    await prisma.dailyShiftSummary.upsert({
      where: { hotel_id_date: { hotel_id, date } },
      update: { ...rooms, ...(notes !== undefined ? { notes } : {}), updated_by_id: actor_id },
      create: {
        hotel_id,
        date,
        total_rooms: boardHasDay ? 0 : total_rooms,
        stay_over_rooms: boardHasDay ? 0 : stay_over_rooms,
        checkout_rooms: boardHasDay ? 0 : checkout_rooms,
        total_people_working,
        notes: notes ?? null,
        created_by_id: actor_id,
      },
    });
    const [view] = await this.getSummariesByDateRange(hotel_id, date, date);
    return view!;
  }
}

/**
 * A production-scale FICTIONAL tenant, and its exact removal (owner, 2026-12-20:
 * "have a production hotel level demo data ready with at most 100 people
 * consisting of all the roles across different regions ... reset the demo data
 * and delete from production afterwards").
 *
 * It exists so a full traversal of the three apps and the web has real volume
 * to look at: long lists, filters, leaderboards, a regional manager scoped to
 * one group of three, a group with nobody in it. The App Review demo
 * (`test hotel` / `test group`) is a separate thing and is never touched here.
 *
 * WHY ROWS ARE WRITTEN DIRECTLY. Creating a user through `users/service.ts`
 * enqueues ACCOUNT_CREATED, which is a real Resend send with the password in it
 * -- 100 users would be 100 paid emails to addresses that do not exist. So
 * people, history and requests are fixture rows. Two things do go through the
 * real services because a bare row is known to be wrong for them: rooms
 * (`importRooms`) and calendar placements (`placeOnCalendar`; a bare
 * WorkerAssignment is invisible to the calendar and refused at check-in, which
 * cost an afternoon on 2026-12-14). Placement enqueues a PUSH only, and seeded
 * users have no device tokens, so nothing is delivered. `seedDemo` still
 * refuses to report success if any EMAIL outbox row appeared while it ran.
 *
 * HOW REMOVAL FINDS EVERYTHING. Every seeded user's email ends in
 * `@<tag>.invalid` (`.invalid` is reserved and can never deliver), every group
 * carries `billing_info = seed:<tag>`, and every hotel sits in one of those
 * groups. `teardownDemo` starts from those three id sets and walks the real
 * foreign-key graph out of Postgres, so a table added next month is removed
 * too instead of leaving an orphan (or a Restrict FK blocking the delete).
 */
import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { assignmentService } from '../modules/assignments/service.js';
import { refreshWorkerOverallRating } from '../modules/quality/service.js';
import { todayInCalendarTimezone } from './utils.js';

export interface SeedOptions {
  /** Lowercase run id, e.g. `demo-20261220`. Becomes the email domain and the group tag. */
  tag: string;
  /** bcrypt hash of the shared demo password, made by the caller so the password never reaches the host. */
  passwordHash: string;
  /** Workers per staffed hotel. 9 gives ~92 people in total; tests use 2. */
  workersPerHotel?: number;
  /** Past days of history. 28 in production; tests use 3. */
  historyDays?: number;
  /** Future days of placements, today included. */
  futureDays?: number;
}

export interface SeedResult {
  tag: string;
  counts: Record<string, number>;
  logins: Array<{ role: string; email: string; hotel?: string; group?: string; note?: string }>;
}

type Prisma = PrismaClient;
type Role = 'ADMIN' | 'REGIONAL_MANAGER' | 'MANAGER' | 'WORKER' | 'CHECKER';

export const domainOf = (tag: string) => `@${tag}.invalid`;
export const groupTagOf = (tag: string) => `seed:${tag}`;

const assertTag = (tag: string) => {
  if (!/^demo-[a-z0-9-]{3,40}$/.test(tag)) throw new Error(`Bad seed tag "${tag}": expected demo-<lowercase id>`);
};

// Three regions, staffed; a fourth with one empty hotel, for empty states.
const REGIONS = [
  { group: 'Demo Nord (Hamburg)', hotels: [
    { name: 'Demo Hafenblick', city: 'Hamburg', address: 'Kehrwieder 1', geofence: { lat: 53.5438, lng: 9.9862 } },
    { name: 'Demo Alsterhof', city: 'Hamburg', address: 'Jungfernstieg 2' },
    { name: 'Demo Förde Kiel', city: 'Kiel', address: 'Kiellinie 3' },
  ] },
  { group: 'Demo Süd (München)', hotels: [
    { name: 'Demo Isartor', city: 'München', address: 'Isartorplatz 4' },
    { name: 'Demo Englischer Garten', city: 'München', address: 'Königinstraße 5' },
    { name: 'Demo Fuggerstadt', city: 'Augsburg', address: 'Maximilianstraße 6' },
  ] },
  { group: 'Demo West (Köln)', hotels: [
    { name: 'Demo Domblick', city: 'Köln', address: 'Domkloster 7' },
    { name: 'Demo Rheinufer', city: 'Düsseldorf', address: 'Rheinuferpromenade 8' },
  ] },
] as const;
const EMPTY_REGION = { group: 'Demo Ost (leer)', hotel: { name: 'Demo Leerstand', city: 'Leipzig', address: 'Augustusplatz 9' } };

const FIRST = ['Lena', 'Jonas', 'Mia', 'Paul', 'Emma', 'Ben', 'Hanna', 'Elias', 'Sofia', 'Noah', 'Lea', 'Finn', 'Marie', 'Luis', 'Amira', 'Yusuf', 'Ana', 'Mateo', 'Olga', 'Tariq'];
const LAST = ['Beispiel', 'Muster', 'Probe', 'Testmann', 'Fiktiv', 'Platzhalter', 'Vorlage', 'Entwurf'];

/** Deterministic pseudo-random, so a re-run produces the same tenant. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const dayDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const isoPlus = (iso: string, n: number) => {
  const d = dayDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** A Berlin wall-clock time on `iso`, close enough for fixture history (CET in December). */
const at = (iso: string, hh: number, mm = 0) => new Date(`${iso}T${String(hh - 1).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00.000Z`);

async function chunked<T>(rows: T[], size: number, fn: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += size) await fn(rows.slice(i, i + size));
}

export async function seedDemo(p: Prisma, opts: SeedOptions): Promise<SeedResult> {
  assertTag(opts.tag);
  const { tag, passwordHash } = opts;
  const workersPerHotel = opts.workersPerHotel ?? 9;
  const historyDays = opts.historyDays ?? 28;
  const futureDays = opts.futureDays ?? 7;
  const DOMAIN = domainOf(tag);
  const rand = rng([...tag].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const started = new Date();

  // Idempotent: a re-run of the same tag replaces it.
  await teardownDemo(p, tag);

  const counts: Record<string, number> = {};
  const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);
  const logins: SeedResult['logins'] = [];
  let seq = 0;
  const person = async (role: Role, key: string, extra: { preferred_language?: string; is_active?: boolean } = {}) => {
    const n = ++seq;
    const u = await p.user.create({
      data: {
        email: `${key}${DOMAIN}`,
        password_hash: passwordHash,
        first_name: `Demo ${pick(FIRST)}`,
        last_name: `${pick(LAST)} ${n}`,
        role,
        email_verified_at: new Date(),
        ...extra,
      },
    });
    bump(`users.${role}`);
    return u;
  };
  const employ = (userId: string, groupId: string, hotelId: string | null, status: 'ACTIVE' | 'PENDING' | 'DEACTIVATED' | 'DELETED' = 'ACTIVE') =>
    p.employmentRecord.create({
      data: {
        user_id: userId,
        employee_id: `${tag.toUpperCase()}-${String(++seq).padStart(4, '0')}`,
        job_title: 'Demo',
        start_date: dayDate(isoPlus(todayInCalendarTimezone(), -120)),
        status,
        hotel_group_id: status === 'PENDING' ? null : groupId,
        primary_hotel_id: status === 'PENDING' ? null : hotelId,
        target_hotel_group_id: status === 'PENDING' ? groupId : null,
        target_primary_hotel_id: status === 'PENDING' ? hotelId : null,
        submitted_for_review_at: status === 'PENDING' ? new Date() : null,
        employment_type: 'FULL_TIME',
      } as never,
    });

  const admin = await person('ADMIN', 'admin');
  logins.push({ role: 'admin', email: admin.email, note: 'seed checks only; never handed to agents or App Review' });

  const hk = new HousekeepingService();
  const today = todayInCalendarTimezone();
  type Staffed = { hotelId: string; hotelName: string; groupName: string; managerId: string; workers: string[]; checkers: string[]; rooms: Array<{ number: string; key: string }> };
  const staffed: Staffed[] = [];
  let edgeDone = false;

  for (const [ri, region] of REGIONS.entries()) {
    const rm = await person('REGIONAL_MANAGER', `rm${ri + 1}`);
    const group = await p.hotelGroup.create({
      data: { name: region.group, billing_info: groupTagOf(tag), regional_manager_user_id: rm.id, regional_manager_assigned_at: new Date() },
    });
    await p.regionalManagerAssignmentHistory.create({ data: { hotel_group_id: group.id, regional_manager_user_id: rm.id, assigned_at: new Date(), assigned_by_id: admin.id } });
    await employ(rm.id, group.id, null);
    bump('groups');
    logins.push({ role: 'regional_manager', email: rm.email, group: region.group });

    for (const [hi, h] of region.hotels.entries()) {
      const mgr = await person('MANAGER', `mgr${ri + 1}${hi + 1}`);
      const geo = 'geofence' in h ? { latitude: h.geofence.lat, longitude: h.geofence.lng } : {};
      const hotel = await p.hotel.create({
        data: {
          name: h.name, city: h.city, address: h.address, hotel_group_id: group.id, manager_user_id: mgr.id,
          contact_email: `frontdesk-${ri + 1}${hi + 1}${DOMAIN}`, default_room_minutes: 25 + Math.floor(rand() * 3) * 5, ...geo,
        },
      });
      await employ(mgr.id, group.id, hotel.id);
      bump('hotels');
      logins.push({ role: 'manager', email: mgr.email, hotel: h.name, group: region.group, note: 'geofence' in h ? 'hotel has a geofence' : undefined });

      // Rooms through the real import, then a spread of ideal minutes.
      const floors = 2 + (hi % 2);
      const mgrActor = { userId: mgr.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotel.id } } as never;
      const rows = Array.from({ length: floors }, (_, f) =>
        Array.from({ length: 8 }, (_, r) => ({ floor: `${f + 1}. OG`, number: `${f + 1}${String(r + 1).padStart(2, '0')}` }))).flat();
      await hk.importRooms(mgrActor, hotel.id, rows);
      const rooms = await p.hotelRoom.findMany({ where: { hotel_id: hotel.id }, select: { id: true, number: true, room_key: true } });
      for (const r of rooms) if (rand() < 0.4) await p.hotelRoom.update({ where: { id: r.id }, data: { ideal_minutes: pick([20, 25, 35, 40, 45]) } });
      bump('rooms', rooms.length);

      const s: Staffed = { hotelId: hotel.id, hotelName: h.name, groupName: region.group, managerId: mgr.id, workers: [], checkers: [], rooms: rooms.map((r) => ({ number: r.number, key: r.room_key })) };
      const nCheckers = hi === 0 ? 2 : 1;
      for (let c = 0; c < nCheckers; c++) {
        const u = await person('CHECKER', `chk${ri + 1}${hi + 1}${c + 1}`);
        await employ(u.id, group.id, hotel.id);
        await p.hotelWorker.create({ data: { hotel_id: hotel.id, worker_id: u.id, position: 'checker', status: 'ACTIVE', joined_at: new Date() } as never });
        s.checkers.push(u.id);
        if (c === 0) logins.push({ role: 'checker', email: u.email, hotel: h.name, group: region.group });
      }
      for (let w = 0; w < workersPerHotel; w++) {
        const u = await person('WORKER', `w${ri + 1}${hi + 1}${String(w + 1).padStart(2, '0')}`);
        await employ(u.id, group.id, hotel.id);
        await p.hotelWorker.create({ data: { hotel_id: hotel.id, worker_id: u.id, position: 'cleaner', status: 'ACTIVE', joined_at: new Date() } as never });
        s.workers.push(u.id);
        if (w === 0) logins.push({ role: 'worker', email: u.email, hotel: h.name, group: region.group });
      }

      // Edge-state people, once, in the first non-geofenced hotel.
      if (!edgeDone && !('geofence' in h)) {
        edgeDone = true;
        const pending = await person('WORKER', 'edge-pending');
        await employ(pending.id, group.id, hotel.id, 'PENDING');
        const paused = await person('WORKER', 'edge-paused');
        await employ(paused.id, group.id, hotel.id, 'DEACTIVATED');
        const left = await person('WORKER', 'edge-left', { is_active: false });
        await employ(left.id, group.id, hotel.id, 'DELETED');
        const de = await person('WORKER', 'edge-de', { preferred_language: 'de' });
        await employ(de.id, group.id, hotel.id);
        const ar = await person('WORKER', 'edge-ar', { preferred_language: 'ar' });
        await employ(ar.id, group.id, hotel.id);
        for (const u of [de, ar]) {
          await p.hotelWorker.create({ data: { hotel_id: hotel.id, worker_id: u.id, position: 'cleaner', status: 'ACTIVE', joined_at: new Date() } as never });
          s.workers.push(u.id);
        }
        logins.push(
          { role: 'worker', email: pending.email, hotel: h.name, note: 'onboarding pending review' },
          { role: 'worker', email: paused.email, hotel: h.name, note: 'deactivated (paused)' },
          { role: 'worker', email: left.email, hotel: h.name, note: 'left company, account inactive: login must be refused' },
          { role: 'worker', email: de.email, hotel: h.name, note: 'German UI' },
          { role: 'worker', email: ar.email, hotel: h.name, note: 'Arabic (RTL) UI' },
        );
      }
      staffed.push(s);
    }
  }

  // The empty region: a group and hotel with nobody in them.
  const emptyGroup = await p.hotelGroup.create({ data: { name: EMPTY_REGION.group, billing_info: groupTagOf(tag) } });
  await p.hotel.create({ data: { ...EMPTY_REGION.hotel, hotel_group_id: emptyGroup.id, contact_email: `frontdesk-empty${DOMAIN}` } });
  bump('groups');
  bump('hotels');

  // ---- leave: one on vacation this week, one sick today -----------------------
  const absent = new Set<string>();
  const s0 = staffed[1]!;
  const onLeave = s0.workers[1]!, sick = s0.workers[2]!;
  for (let d = 0; d < Math.min(5, futureDays); d++) {
    await p.calendarAbsence.create({ data: { worker_id: onLeave, day: dayDate(isoPlus(today, d)), kind: 'VACATION', reason: 'Demo: Urlaub', marked_by_id: s0.managerId } });
    absent.add(`${onLeave}|${isoPlus(today, d)}`);
    bump('absences');
  }
  await p.calendarAbsence.create({ data: { worker_id: sick, day: dayDate(today), kind: 'SICK', reason: 'Demo: krank', marked_by_id: s0.managerId } });
  absent.add(`${sick}|${today}`);
  bump('absences');

  // ---- today and the coming week, through the real placement path -------------
  for (const s of staffed) {
    const mgrScope = { userId: s.managerId, role: 'manager', scope: { type: 'hotel' as const, hotel_id: s.hotelId } };
    const checkedIn: string[] = [];
    for (const who of [...s.workers, ...s.checkers]) {
      for (let d = 0; d < futureDays; d++) {
        const iso = isoPlus(today, d);
        if (absent.has(`${who}|${iso}`)) continue;
        if (d > 0 && rand() < 0.3) continue; // days off
        const placed = await assignmentService.placeOnCalendar({ worker_id: who, hotel_id: s.hotelId, day: iso }, mgrScope as never);
        bump('placements');
        if (d === 0 && rand() < 0.6) {
          // Never in the future: rooms can't be logged before the check-in time
          // (rooms/service.ts), and a 07:00 check-in seeded at 01:00 blocked
          // every Finish in the 2026-12-20 traversal.
          const checkIn = new Date(Math.min(+at(today, 7, Math.floor(rand() * 30)), Date.now() - 3600_000));
          await p.workerAssignment.update({ where: { id: placed.assignment.id }, data: { status: 'IN_PROGRESS', started_at: checkIn } });
          if (s.workers.includes(who)) checkedIn.push(who);
          bump('checkedInToday');
        }
      }
    }
    // Today's board: occupancy for every room, a few rooms each for those on shift.
    const mgrActor = { userId: s.managerId, role: 'manager', scope: { type: 'hotel', hotel_id: s.hotelId } } as never;
    const occ = ['DEPARTURE', 'STAYOVER', 'ARRIVAL', 'DEPARTURE_ARRIVAL', 'OCCUPIED', 'VACANT'] as const;
    await hk.setOccupancy(mgrActor, { hotel_id: s.hotelId, day: today, rooms: s.rooms.map((r) => ({ room: r.number, occupancy: pick(occ) as never })) });
    const free = s.rooms.map((r) => r.number);
    for (const who of checkedIn) {
      const mine = free.splice(0, 3 + Math.floor(rand() * 3));
      if (mine.length) await hk.assignRooms(mgrActor, { hotel_id: s.hotelId, day: today, rooms: mine, worker_id: who, action: 'assign' });
      bump('roomsAssignedToday', mine.length);
    }
  }

  // ---- four weeks of history: fixture rows, written in bulk -------------------
  const assignments: object[] = [], entries: object[] = [], attendance: object[] = [], logs: object[] = [], checks: object[] = [];
  for (const s of staffed) {
    for (let d = 1; d <= historyDays; d++) {
      const iso = isoPlus(today, -d);
      const pool = [...s.rooms];
      for (const who of [...s.workers, ...s.checkers]) {
        if (rand() < 0.4) continue;
        const id = randomUUID();
        const late = rand() < 0.12 ? 5 + Math.floor(rand() * 25) : 0;
        const inAt = at(iso, 7, late), outAt = at(iso, 14 + Math.floor(rand() * 2), Math.floor(rand() * 59));
        assignments.push({ id, worker_id: who, hotel_id: s.hotelId, assigned_by_id: s.managerId, day: dayDate(iso), status: 'COMPLETED', confirmed_at: at(iso, 6), started_at: inAt, completed_at: outAt });
        entries.push({ id: randomUUID(), assignment_id: id, worker_id: who, hotel_id: s.hotelId, day: dayDate(iso), placed_by_id: s.managerId });
        attendance.push({ id: randomUUID(), assignment_id: id, worker_id: who, hotel_id: s.hotelId, status: late ? 'LATE' : 'PRESENT', check_in_at: inAt, check_out_at: outAt, expected_start: at(iso, 7), expected_end: at(iso, 15), minutes_late: late || null, minutes_worked: Math.round((+outAt - +inAt) / 60000) });
        if (!s.workers.includes(who)) continue;
        for (let r = 0, n = 3 + Math.floor(rand() * 6); r < n && pool.length; r++) {
          const room = pool.splice(Math.floor(rand() * pool.length), 1)[0]!;
          const logId = randomUUID();
          let verification_id: string | null = null;
          if (rand() < 0.3 && s.checkers.length) {
            verification_id = randomUUID();
            const rework = rand() < 0.15;
            checks.push({ id: verification_id, assignment_id: id, hotel_id: s.hotelId, verified_by_id: pick(s.checkers), worker_id: who, room_number: room.number, score: rework ? 55 + Math.floor(rand() * 15) : 80 + Math.floor(rand() * 20), status: rework ? 'NEEDS_REWORK' : 'PASSED', rework_required: rework, rework_notes: rework ? 'Demo: Bad nachwischen' : null, rework_completed_at: rework ? at(iso, 13) : null });
          }
          logs.push({ id: logId, assignment_id: id, hotel_id: s.hotelId, worker_id: who, day: dayDate(iso), room_number: room.number, room_key: room.key, ideal_minutes: 30, verification_id, logged_at: at(iso, 8 + r) });
        }
      }
    }
  }
  await chunked(assignments, 500, (part) => p.workerAssignment.createMany({ data: part as never }));
  await chunked(entries, 500, (part) => p.calendarEntry.createMany({ data: part as never }));
  await chunked(attendance, 500, (part) => p.attendance.createMany({ data: part as never }));
  await chunked(checks, 500, (part) => p.qualityVerification.createMany({ data: part as never }));
  await chunked(logs, 500, (part) => p.roomLog.createMany({ data: part as never }));
  // The leaderboard reads WorkerOverallRating, an aggregate the real paths
  // refresh on every status change. Placement above refreshed it BEFORE the
  // history existed, so without this every seeded worker showed 0 completed
  // and 0.00 rating while Analytics (computed live) showed 510 completed --
  // which read as a product bug in the 2026-12-20 traversal (RM-LB-1).
  bump('aggregatesRefreshed', await refreshDemoAggregates(p, tag));
  bump('historyShifts', assignments.length);
  bump('historyRoomsCleaned', logs.length);
  bump('historyInspections', checks.length);

  // ---- job requests and payslip requests ---------------------------------------
  for (const s of staffed) {
    const base = { hotel_id: s.hotelId, created_by_id: s.managerId, position: 'cleaner', shift_start_time: '07:00', shift_end_time: '15:00', description: 'Demo: Zusatzschicht' };
    await p.jobRequest.createMany({
      data: [
        { ...base, shift_date: dayDate(isoPlus(today, 3)), workers_needed: 2, status: 'OPEN', published_at: new Date() },
        { ...base, shift_date: dayDate(isoPlus(today, 6)), workers_needed: 1, status: 'OPEN', published_at: new Date(), target_role: 'CHECKER', position: 'checker' },
        { ...base, shift_date: dayDate(isoPlus(today, -5)), workers_needed: 1, workers_confirmed: 1, status: 'FILLED', published_at: at(isoPlus(today, -9), 9), filled_at: at(isoPlus(today, -8), 9) },
        { ...base, shift_date: dayDate(isoPlus(today, 2)), workers_needed: 1, status: 'CANCELLED', cancelled_at: new Date(), cancellation_reason: 'Demo: nicht mehr nötig' },
      ] as never,
    });
    bump('jobRequests', 4);
    const month = isoPlus(today, -today.slice(8, 10) as unknown as number);
    for (const [i, who] of s.workers.slice(0, 3).entries()) {
      await p.payslipRequest.create({
        data: { worker_id: who, period_start: dayDate(`${month.slice(0, 8)}01`), period_end: dayDate(month), ...(i === 0 ? { status: 'FULFILLED', fulfilled_by_id: s.managerId, fulfilled_at: new Date() } : {}) },
      });
      bump('payslipRequests');
    }
  }

  // ---- the guarantee: no email was queued while this ran -------------------------
  const emails = await p.outboxEvent.count({ where: { transport: 'EMAIL', created_at: { gte: started } } });
  if (emails > 0) throw new Error(`Seed queued ${emails} EMAIL outbox row(s) -- stop the worker drain and inspect before anything is sent`);
  counts.people = Object.entries(counts).filter(([k]) => k.startsWith('users.')).reduce((a, [, v]) => a + v, 0);
  return { tag, counts, logins };
}

/** Move today's seeded check-ins that lie in the future to an hour ago. Returns how many. */
export async function backdateFutureCheckIns(p: Prisma, tag: string): Promise<number> {
  assertTag(tag);
  const r = await p.workerAssignment.updateMany({
    where: { worker: { email: { endsWith: domainOf(tag) } }, status: 'IN_PROGRESS', started_at: { gt: new Date() } },
    data: { started_at: new Date(Date.now() - 3600_000) },
  });
  return r.count;
}

/** Recompute each seeded person's leaderboard aggregate through the real refresh. Returns how many. */
export async function refreshDemoAggregates(p: Prisma, tag: string): Promise<number> {
  assertTag(tag);
  const people = await p.user.findMany({ where: { email: { endsWith: domainOf(tag) }, role: { in: ['WORKER', 'CHECKER'] } }, select: { id: true } });
  for (const { id } of people) await p.$transaction((tx) => refreshWorkerOverallRating(tx as never, id));
  return people.length;
}

// ============================================================================
// Teardown: walk the FK graph from the seeded users, hotels and groups.
// ============================================================================

type Fk = { child: string; childCol: string; parent: string; parentCol: string; nullable: boolean };
/** Rows of these tables are never deleted for merely POINTING at seeded data; the pointer is nulled. */
const CORE = new Set(['User', 'Hotel', 'HotelGroup']);

async function loadFks(p: Prisma): Promise<Fk[]> {
  return p.$queryRawUnsafe<Fk[]>(`
    SELECT c.relname AS child, ca.attname AS "childCol", pr.relname AS parent, pa.attname AS "parentCol", NOT ca.attnotnull AS nullable
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid
    JOIN pg_class pr ON pr.oid = k.confrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = current_schema()
    JOIN pg_attribute ca ON ca.attrelid = k.conrelid AND ca.attnum = k.conkey[1]
    JOIN pg_attribute pa ON pa.attrelid = k.confrelid AND pa.attnum = k.confkey[1]
    WHERE k.contype = 'f' AND array_length(k.conkey, 1) = 1`);
}

export interface TeardownResult {
  deleted: Record<string, number>;
  nulledOutsideSeed: Record<string, number>;
  /** Dry run only: rows that would be deleted but reference a user who is NOT seeded, per `Table.column`. */
  realUserRefs: Record<string, number>;
}

/**
 * SR-17 (2026-12-20 audit): the teardown detached real rows that pointed at
 * seeded data and deleted every row hanging off a seeded hotel, whoever it
 * belonged to, reporting it only afterwards. On production that is too late
 * to look. With `refuseOutsideSeed`, a dry pass runs first and the real run
 * refuses, before writing anything, if real data would be detached
 * (nulledOutsideSeed) or deleted (realUserRefs). The detach design itself is
 * kept for the case an operator has reviewed and accepts.
 */
export class TeardownRefusedError extends Error {
  constructor(readonly preview: TeardownResult) {
    super(
      `Teardown refused: real data would be touched. nulledOutsideSeed=${JSON.stringify(preview.nulledOutsideSeed)} ` +
        `realUserRefs=${JSON.stringify(preview.realUserRefs)}. Review these rows, then re-run without the refusal.`
    );
    this.name = 'TeardownRefusedError';
  }
}

export async function teardownDemo(
  p: Prisma,
  tag: string,
  { dryRun = false, refuseOutsideSeed = false }: { dryRun?: boolean; refuseOutsideSeed?: boolean } = {}
): Promise<TeardownResult> {
  assertTag(tag);
  if (refuseOutsideSeed && !dryRun) {
    const preview = await teardownDemo(p, tag, { dryRun: true });
    if (Object.keys(preview.nulledOutsideSeed).length || Object.keys(preview.realUserRefs).length) {
      throw new TeardownRefusedError(preview);
    }
  }
  const users = (await p.user.findMany({ where: { email: { endsWith: domainOf(tag) } }, select: { id: true } })).map((r) => r.id);
  const groups = (await p.hotelGroup.findMany({ where: { billing_info: groupTagOf(tag) }, select: { id: true } })).map((r) => r.id);
  const hotels = groups.length ? (await p.hotel.findMany({ where: { hotel_group_id: { in: groups } }, select: { id: true } })).map((r) => r.id) : [];
  const result: TeardownResult = { deleted: {}, nulledOutsideSeed: {}, realUserRefs: {} };
  if (!users.length && !groups.length) return result;

  const fks = await loadFks(p);
  const seeded = { User: new Set(users), Hotel: new Set(hotels), HotelGroup: new Set(groups) } as Record<string, Set<string>>;
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const dryIds: Record<string, Set<string>> = {};

  const run = async (tx: Prisma) => {
    // Delete rows of `table` whose `col` is in `values`, after everything that references them.
    const purge = async (table: string, col: string, values: string[], depth: number): Promise<void> => {
      if (!values.length) return;
      if (depth > 12) throw new Error(`FK walk too deep at ${table}.${col}`);
      for (const fk of fks.filter((f) => f.parent === table)) {
        const keys = (await tx.$queryRawUnsafe<Array<{ v: string }>>(
          `SELECT ${q(fk.parentCol)}::text AS v FROM ${q(table)} WHERE ${q(col)}::text = ANY($1::text[]) AND ${q(fk.parentCol)} IS NOT NULL`, values)).map((r) => r.v);
        if (!keys.length) continue;
        if (CORE.has(fk.child) && fk.nullable) {
          // A core row pointing at seeded data: null the pointer unless the row is itself seeded.
          const outside = await tx.$queryRawUnsafe<Array<{ id: string }>>(
            `SELECT id FROM ${q(fk.child)} WHERE ${q(fk.childCol)}::text = ANY($1::text[])`, keys);
          const foreign = outside.filter((r) => !seeded[fk.child]!.has(r.id));
          if (foreign.length) result.nulledOutsideSeed[`${fk.child}.${fk.childCol}`] = foreign.length;
          if (!dryRun) await tx.$executeRawUnsafe(`UPDATE ${q(fk.child)} SET ${q(fk.childCol)} = NULL WHERE ${q(fk.childCol)}::text = ANY($1::text[])`, keys);
          continue;
        }
        if (fk.child === table && fk.childCol === col) continue;
        await purge(fk.child, fk.childCol, keys, depth + 1);
      }
      if (dryRun) {
        // Nothing is deleted, so a row reachable by several FK paths would be
        // counted once per path (RoomLog showed 28k for 4k seeded, 2026-12-20).
        // Count distinct ids instead, so the dry run can be checked against the seed.
        const ids = await tx.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id::text AS id FROM ${q(table)} WHERE ${q(col)}::text = ANY($1::text[])`, values);
        const set = (dryIds[table] ??= new Set());
        ids.forEach((r) => set.add(r.id));
        if (set.size) result.deleted[table] = set.size;
        return;
      }
      const n = await tx.$executeRawUnsafe(`DELETE FROM ${q(table)} WHERE ${q(col)}::text = ANY($1::text[])`, values);
      if (n) result.deleted[table] = (result.deleted[table] ?? 0) + n;
    };
    await purge('Hotel', 'id', hotels, 0);
    await purge('HotelGroup', 'id', groups, 0);
    await purge('User', 'id', users, 0);

    if (dryRun) {
      // Of the rows that would go, which name a user who is not seeded? A real
      // worker's shift at a seeded hotel, say, or a real admin's audit row.
      for (const [table, idSet] of Object.entries(dryIds)) {
        if (table === 'User' || !idSet.size) continue;
        for (const fk of fks.filter((f) => f.child === table && f.parent === 'User')) {
          const [row] = await tx.$queryRawUnsafe<Array<{ n: bigint }>>(
            `SELECT count(*) AS n FROM ${q(table)} WHERE id::text = ANY($1::text[]) AND ${q(fk.childCol)} IS NOT NULL AND NOT (${q(fk.childCol)}::text = ANY($2::text[]))`,
            [...idSet], users);
          const n = Number(row?.n ?? 0);
          if (n) result.realUserRefs[`${table}.${fk.childCol}`] = n;
        }
      }
    }
  };

  await p.$transaction((tx) => run(tx as unknown as Prisma), { timeout: 600_000, maxWait: 30_000 });
  return result;
}

/** Rows anywhere that still reference the seeded tag, for verification after teardown. */
export async function residueOf(p: Prisma, tag: string) {
  const users = await p.user.count({ where: { email: { endsWith: domainOf(tag) } } });
  const groups = await p.hotelGroup.count({ where: { billing_info: groupTagOf(tag) } });
  const hotels = await p.hotel.count({ where: { contact_email: { endsWith: domainOf(tag) } } });
  return { users, groups, hotels };
}

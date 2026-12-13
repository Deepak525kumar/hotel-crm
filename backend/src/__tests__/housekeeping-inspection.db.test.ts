import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Checker inspections on the room board (ROOM_BOARD_PLAN step 5, ADR-076),
 * against a REAL Postgres. Every case reads the rows back: on this codebase a
 * success response has more than once meant nothing, or the wrong thing, was
 * written.
 *
 * Only object storage is mocked (S3 is an external service; the photo guard
 * under test runs before it). Fictional people and hotels, tagged and deleted.
 */

jest.mock('../lib/logger.js', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../modules/documents/storage.js', () => ({
  getStorageClient: async () => ({
    upload: async () => undefined,
    uploadFile: async () => undefined,
    getPresignedUrl: async () => 'https://signed.example/p.jpg',
    delete: async () => undefined,
  }),
  generateQualityPhotoKey: (assignmentId: string, kind: string, name: string) =>
    `quality/${assignmentId}/${kind}/test/${name}`,
}));

import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { QualityService } from '../modules/quality/service.js';
import { RecordInspectionSchema } from '../modules/quality/types.js';
import { todayInCalendarTimezone } from '../lib/utils.js';

jest.setTimeout(60_000);

const p = getPrisma();
const hk = new HousekeepingService();
const qs = new QualityService();
const tag = `hki${Date.now()}`;
const today = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
const photo = { path: __filename, size: 10, mimeType: 'image/jpeg', originalName: 'room.jpg' };

type Actor = { userId: string; role: string; scope?: any };
let hotelId = '';
let otherHotelId = '';
let mgr: Actor, mira: Actor, jonas: Actor, kira: Actor, otto: Actor;
let miraShiftId = '';
const roomId: Record<string, string> = {};

const rowOf = (num: string) => p.roomDay.findFirst({ where: { room_id: roomId[num]!, day: today } });

async function mkUser(role: string, name: string) {
  return p.user.create({
    data: { email: `${tag}-${name}@example.invalid`, password_hash: 'x', first_name: name, last_name: 'Beispiel', role: role as never },
  });
}

async function shift(workerId: string, hotel = hotelId) {
  return p.workerAssignment.create({
    data: { worker_id: workerId, hotel_id: hotel, assigned_by_id: mgr.userId, day: today, status: 'IN_PROGRESS', started_at: new Date(Date.now() - 3600e3) },
  });
}

async function cleaned(num: string) {
  await hk.startRoom(mira, roomId[num]!);
  await hk.finishRoom(mira, roomId[num]!);
  expect((await rowOf(num))!.cleaning_status).toBe('INSPECTION');
}

const ticks = (o: Record<string, number>) => o;

beforeAll(async () => {
  const h = await p.hotel.create({ data: { name: `${tag} Seeblick`, city: 'Berlin', address: 'Probeweg 1' } });
  const h2 = await p.hotel.create({ data: { name: `${tag} Waldrand`, city: 'Berlin', address: 'Probeweg 2' } });
  hotelId = h.id;
  otherHotelId = h2.id;
  const admin = await mkUser('ADMIN', 'Alma');
  mgr = { userId: admin.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotelId } };
  const [a, b, c, d] = await Promise.all([mkUser('WORKER', 'Mira'), mkUser('WORKER', 'Jonas'), mkUser('CHECKER', 'Kira'), mkUser('CHECKER', 'Otto')]);
  mira = { userId: a.id, role: 'worker' };
  jonas = { userId: b.id, role: 'worker' };
  kira = { userId: c.id, role: 'checker' };
  otto = { userId: d.id, role: 'checker' };
  miraShiftId = (await shift(mira.userId)).id;
  await shift(jonas.userId);
  await shift(kira.userId);
  await shift(otto.userId, otherHotelId);
  await hk.importRooms(mgr, hotelId, ['101', '102', '103', '104', '105', '106'].map((n) => ({ floor: '1. OG', number: n })));
  for (const r of await p.hotelRoom.findMany({ where: { hotel_id: hotelId } })) roomId[r.number] = r.id;
  await hk.setOccupancy(mgr, { hotel_id: hotelId, rooms: ['101', '102', '103', '104', '105', '106'].map((room) => ({ room, occupancy: 'DEPARTURE' as const })) });
  for (const n of ['101', '102', '103', '104', '105']) await cleaned(n);
});

afterAll(async () => {
  const hotels = [hotelId, otherHotelId];
  await p.roomLog.updateMany({ where: { hotel_id: { in: hotels } }, data: { verification_id: null } });
  await p.reworkRound.deleteMany({ where: { verification: { hotel_id: { in: hotels } } } });
  await p.qualityVerification.deleteMany({ where: { hotel_id: { in: hotels } } });
  await p.hotel.deleteMany({ where: { id: { in: hotels } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('checker inspections on the room board (real database)', () => {
  it('the checker on shift sees the waiting rooms with who cleaned them and when', async () => {
    const board = await hk.board(kira, { status: 'INSPECTION' as never });
    const rooms = board.floors.flatMap((f) => f.rooms);
    const r101 = rooms.find((r) => r.number === '101')!;
    expect(rooms.every((r) => r.cleaning_status === 'INSPECTION')).toBe(true);
    expect(r101.room_day_id).toBe((await rowOf('101'))!.id);
    expect(r101.cleaned_by).toEqual({ id: mira.userId, name: 'Mira Beispiel' });
    expect(r101.cleaning_finished_at).not.toBeNull();
  });

  it('complete: room CLEAN, score from ticks, client worker/score/room ignored', async () => {
    const day = (await rowOf('101'))!;
    const res = await qs.recordInspection(
      {
        room_day_id: day.id,
        // All four would be wrong if trusted.
        assignment_id: 'bogus', worker_id: jonas.userId, room_number: '999', score: 5,
        criteria_scores: ticks({ dust: 100, bathroom: 100, bed_linen: 0, mirror: 100 }),
        outcome: 'complete',
      },
      kira,
      [photo]
    );
    const v = await p.qualityVerification.findUniqueOrThrow({ where: { id: res.verification.id } });
    expect(v.score).toBe(75);
    expect(v.status).toBe('PASSED');
    expect(v.worker_id).toBe(mira.userId);
    expect(v.assignment_id).toBe(miraShiftId);
    expect(v.room_number).toBe('101');
    expect(v.criteria_scores).toEqual({ dust: 100, bathroom: 100, bed_linen: 0, mirror: 100 });
    const after = (await rowOf('101'))!;
    expect(after.cleaning_status).toBe('CLEAN');
    expect(after.status_changed_by_id).toBe(kira.userId);
    const log = await p.roomLog.findUniqueOrThrow({ where: { id: after.room_log_id! } });
    expect(log.verification_id).toBe(v.id);
    const ev = await p.roomStatusEvent.findFirst({ where: { room_day_id: after.id, to_status: 'CLEAN' } });
    expect(ev).toMatchObject({ from_status: 'INSPECTION', actor_id: kira.userId, source: 'APP' });
  });

  it('a second inspection of the same room is refused and writes nothing', async () => {
    const day = (await rowOf('101'))!;
    const before = await p.qualityVerification.count({ where: { hotel_id: hotelId, room_number: '101' } });
    await expect(
      qs.recordInspection({ room_day_id: day.id, criteria_scores: { dust: 100 }, outcome: 'complete' }, kira, [photo])
    ).rejects.toThrow(/not waiting for inspection/);
    expect(await p.qualityVerification.count({ where: { hotel_id: hotelId, room_number: '101' } })).toBe(before);
  });

  it('two checkers submitting the same room at once: exactly one verification', async () => {
    const day = (await rowOf('105'))!;
    const kira2 = { ...kira };
    const results = await Promise.allSettled([
      qs.recordInspection({ room_day_id: day.id, criteria_scores: { dust: 100 }, outcome: 'complete' }, kira, [photo]),
      qs.recordInspection({ room_day_id: day.id, criteria_scores: { dust: 100 }, outcome: 'complete' }, kira2, [photo]),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await p.qualityVerification.count({ where: { hotel_id: hotelId, room_number: '105' } })).toBe(1);
    expect(await p.roomStatusEvent.count({ where: { room_day_id: day.id, to_status: 'CLEAN' } })).toBe(1);
  });

  it('rework: room UNCLEAN and still the cleaner\'s; rework completion returns it to INSPECTION', async () => {
    const day = (await rowOf('102'))!;
    const res = await qs.recordInspection(
      { room_day_id: day.id, criteria_scores: { dust: 100, bathroom: 0 }, outcome: 'rework', comment: 'Spiegel streifig' },
      kira,
      [photo]
    );
    const v = await p.qualityVerification.findUniqueOrThrow({ where: { id: res.verification.id } });
    expect(v.score).toBe(50);
    expect(v.status).toBe('NEEDS_REWORK');
    let row = (await rowOf('102'))!;
    expect(row.cleaning_status).toBe('UNCLEAN');
    expect(row.cleaned_by_id).toBe(mira.userId);
    expect(row.cleaning_finished_at).toBeNull();
    // Nobody else can take the room over while it is out for rework.
    await expect(hk.startRoom(jonas, roomId['102']!)).rejects.toThrow(/does not need cleaning/);

    const reworkId = res.rework_assignment!.id;
    expect((await p.workerAssignment.findUniqueOrThrow({ where: { id: reworkId } })).worker_id).toBe(mira.userId);
    await qs.completeRework(reworkId, [photo], mira);
    row = (await rowOf('102'))!;
    expect(row.cleaning_status).toBe('INSPECTION');
    expect(row.cleaning_finished_at).not.toBeNull();
    const ev = await p.roomStatusEvent.findFirst({ where: { room_day_id: row.id, from_status: 'UNCLEAN', to_status: 'INSPECTION' } });
    expect(ev).toMatchObject({ actor_id: mira.userId, source: 'APP' });

    // Extra evidence later does not move the room again (checker passes it first).
    await qs.recordInspection({ room_day_id: row.id, criteria_scores: { dust: 100 }, outcome: 'complete' }, kira, [photo]);
    await qs.completeRework(reworkId, [photo], mira);
    expect((await rowOf('102'))!.cleaning_status).toBe('CLEAN');
  });

  it('a checker on shift at another hotel is refused; the room is untouched', async () => {
    const day = (await rowOf('103'))!;
    await expect(
      qs.recordInspection({ room_day_id: day.id, criteria_scores: { dust: 100 }, outcome: 'complete' }, otto, [photo])
    ).rejects.toThrow(/Checker must have an active assignment/);
    expect((await rowOf('103'))!.cleaning_status).toBe('INSPECTION');
    expect(await p.qualityVerification.count({ where: { hotel_id: hotelId, room_number: '103' } })).toBe(0);
    // Nor can that checker list this hotel's board.
    await expect(hk.board(otto, { hotel_id: hotelId })).rejects.toThrow(/scope/);
  });

  it('a photo is still required, and the room stays waiting', async () => {
    const day = (await rowOf('103'))!;
    await expect(
      qs.recordInspection({ room_day_id: day.id, criteria_scores: { dust: 100 }, outcome: 'complete' }, kira, [])
    ).rejects.toThrow(/photo is required/);
    expect((await rowOf('103'))!.cleaning_status).toBe('INSPECTION');
  });

  it('a checklist that is not ticks (or is empty) is refused', async () => {
    const day = (await rowOf('103'))!;
    await expect(
      qs.recordInspection({ room_day_id: day.id, criteria_scores: { dust: 80 }, outcome: 'complete' }, kira, [photo])
    ).rejects.toThrow(/ticked \(100\) or unticked \(0\)/);
    await expect(
      qs.recordInspection({ room_day_id: day.id, outcome: 'complete' }, kira, [photo])
    ).rejects.toThrow(/Tick the checklist/);
    expect((await rowOf('103'))!.cleaning_status).toBe('INSPECTION');
  });

  it('the old path (no room_day_id) is unchanged and does not touch the board', async () => {
    const res = await qs.recordInspection(
      { assignment_id: miraShiftId, worker_id: mira.userId, room_number: '104', score: 55, outcome: 'complete' },
      kira,
      [photo]
    );
    const v = await p.qualityVerification.findUniqueOrThrow({ where: { id: res.verification.id } });
    expect(v.score).toBe(55);
    expect(v.status).toBe('NEEDS_REWORK');
    expect((await rowOf('104'))!.cleaning_status).toBe('INSPECTION');
  });

  it('schema: legacy fields required without room_day_id, optional with it', () => {
    const base = { outcome: 'complete' };
    expect(RecordInspectionSchema.safeParse({ ...base, worker_id: 'w', room_number: '1', score: '80' }).success).toBe(false);
    expect(RecordInspectionSchema.safeParse({ ...base, assignment_id: 'a', worker_id: 'w', room_number: '1', score: '80' }).success).toBe(true);
    expect(RecordInspectionSchema.safeParse({ ...base, room_day_id: 'rd', criteria_scores: '{"dust":100}' }).success).toBe(true);
  });
});

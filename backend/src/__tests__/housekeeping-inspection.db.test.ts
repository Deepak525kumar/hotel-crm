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
import { ReworkExpiryJob } from '../modules/quality/rework-expiry-job.js';
import { assignmentService } from '../modules/assignments/service.js';
import { markRoomInspected } from '../modules/housekeeping/inspection-link.js';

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

const ROOMS = ['101', '102', '103', '104', '105', '106', '107', '108', '109', '110', '111', '112'];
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
  await hk.importRooms(mgr, hotelId, ROOMS.map((n) => ({ floor: '1. OG', number: n })));
  for (const r of await p.hotelRoom.findMany({ where: { hotel_id: hotelId } })) roomId[r.number] = r.id;
  await hk.setOccupancy(mgr, { hotel_id: hotelId, rooms: ROOMS.map((room) => ({ room, occupancy: 'DEPARTURE' as const })) });
  for (const n of ROOMS.filter((r) => r !== '106')) await cleaned(n);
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
    // Owner 2026-12-14: the room screen shows the rework itself, so the board
    // names the cleaner's own open rework task -- and nobody else's.
    const roomOn = async (who: typeof mira) =>
      (await hk.board(who, {})).floors.flatMap((f) => f.rooms).find((r) => r.number === '102');
    expect((await roomOn(mira))?.rework_assignment_id).toBe(reworkId);
    expect((await roomOn(jonas))?.rework_assignment_id).toBeNull();
    // Owner report 2026-12-14: rework could be finished without being on
    // shift. Checked out -> refused, and the round stays open.
    await p.workerAssignment.update({ where: { id: miraShiftId }, data: { status: 'COMPLETED' } });
    await expect(qs.completeRework(reworkId, [photo], mira)).rejects.toThrow(/Check in to your shift/);
    expect((await p.reworkRound.findFirstOrThrow({ where: { assignment_id: reworkId } })).completed_at).toBeNull();
    // Checking in to the rework task itself is not being on shift (review 2026-12-14).
    await p.workerAssignment.update({ where: { id: reworkId }, data: { status: 'IN_PROGRESS', started_at: new Date() } });
    await expect(qs.completeRework(reworkId, [photo], mira)).rejects.toThrow(/Check in to your shift/);
    await p.workerAssignment.update({ where: { id: reworkId }, data: { status: 'CONFIRMED', started_at: null } });
    await p.workerAssignment.update({ where: { id: miraShiftId }, data: { status: 'IN_PROGRESS' } });
    await qs.completeRework(reworkId, [photo], mira);
    expect((await roomOn(mira))?.rework_assignment_id).toBeNull();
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

  const sendBack = async (num: string, by: Actor = kira) => {
    const day = (await rowOf(num))!;
    return qs.recordInspection({ room_day_id: day.id, criteria_scores: { dust: 0, bathroom: 100 }, outcome: 'rework', comment: 'Bad nochmal' }, by, [photo]);
  };
  const events = (rowId: string, to: string, source: string) =>
    p.roomStatusEvent.count({ where: { room_day_id: rowId, to_status: to as never, source: source as never } });

  it('MEDIUM-1: an expired rework releases the held room so another cleaner can start it', async () => {
    const res = await sendBack('107');
    expect((await rowOf('107'))!.cleaned_by_id).toBe(mira.userId);
    await p.reworkRound.updateMany({ where: { assignment_id: res.rework_assignment!.id }, data: { assigned_at: new Date(Date.now() - 4 * 864e5) } });
    await new ReworkExpiryJob(p, { intervalMs: 1000, batchSize: 500 }).run();
    const row = (await rowOf('107'))!;
    // A written-off round is not offered on the board any more (review 2026-12-14).
    const tile = (await hk.board(mira, {})).floors.flatMap((f) => f.rooms).find((r) => r.number === '107');
    expect(tile?.rework_assignment_id).toBeNull();
    expect(row.cleaning_status).toBe('UNCLEAN');
    expect(row.cleaned_by_id).toBeNull();
    expect(await events(row.id, 'UNCLEAN', 'SYSTEM')).toBe(1);
    expect((await hk.startRoom(jonas, roomId['107']!)).cleaning_status).toBe('IN_PROGRESS');
  });

  it('MEDIUM-1: cancelling the rework shift (absence/manager/Orla path) releases the room', async () => {
    const res = await sendBack('108');
    await assignmentService.update(res.rework_assignment!.id, { status: 'CANCELLED', cancellation_reason: 'krank' } as never, mgr.userId, mgr.role, mgr.scope);
    const row = (await rowOf('108'))!;
    expect(row.cleaning_status).toBe('UNCLEAN');
    expect(row.cleaned_by_id).toBeNull();
    expect(await events(row.id, 'UNCLEAN', 'SYSTEM')).toBe(1);
  });

  it('MEDIUM-2: a re-clean by another cleaner never links the first cleaner\'s log; rework still returns the room', async () => {
    await hk.startRoom(mira, roomId['106']!);
    await hk.finishRoom(mira, roomId['106']!);
    await hk.setStatus(mgr, roomId['106']!, { status: 'UNCLEAN' as never });
    await hk.startRoom(jonas, roomId['106']!);
    await hk.finishRoom(jonas, roomId['106']!);
    const before = (await rowOf('106'))!;
    const miraLog = await p.roomLog.findUniqueOrThrow({ where: { id: before.room_log_id! } });
    expect(miraLog.worker_id).toBe(mira.userId);

    const res = await sendBack('106');
    const v = await p.qualityVerification.findUniqueOrThrow({ where: { id: res.verification.id } });
    expect(v.worker_id).toBe(jonas.userId);
    expect((await p.roomLog.findUniqueOrThrow({ where: { id: miraLog.id } })).verification_id).toBeNull();
    const held = (await rowOf('106'))!;
    expect(held.cleaning_status).toBe('UNCLEAN');
    expect(held.cleaned_by_id).toBe(jonas.userId);

    await qs.completeRework(res.rework_assignment!.id, [photo], jonas);
    expect((await rowOf('106'))!.cleaning_status).toBe('INSPECTION');
  });

  it('LOW-1: the commit-time swap refuses a room whose cleaner changed after it was resolved', async () => {
    const row = (await rowOf('111'))!;
    const resolved = { room_day_id: row.id, cleaned_by_id: row.cleaned_by_id, room_log_id: row.room_log_id! };
    await p.roomDay.update({ where: { id: row.id }, data: { cleaned_by_id: jonas.userId } });
    await expect(p.$transaction((tx) => markRoomInspected(tx, resolved, 'complete', kira.userId))).rejects.toThrow(/already been checked/);
    expect((await rowOf('111'))!.cleaning_status).toBe('INSPECTION');
    await p.roomDay.update({ where: { id: row.id }, data: { cleaned_by_id: row.cleaned_by_id } });
  });

  it('LOW-2: reopening a board check after a completed round holds the room again; completion returns it', async () => {
    const res = await sendBack('112');
    await qs.completeRework(res.rework_assignment!.id, [photo], mira);
    expect((await rowOf('112'))!.cleaning_status).toBe('INSPECTION');
    const again = await qs.assignRework({ verification_id: res.verification.id, notes: 'Immer noch Staub' }, kira);
    let row = (await rowOf('112'))!;
    expect(row.cleaning_status).toBe('UNCLEAN');
    expect(row.cleaned_by_id).toBe(mira.userId);
    await qs.completeRework(again.id, [photo], mira);
    row = (await rowOf('112'))!;
    expect(row.cleaning_status).toBe('INSPECTION');
  });

  it('owner 2026-12-13: complete at a low score is PASSED and CLEAN; rework at 100 is NEEDS_REWORK and UNCLEAN', async () => {
    const low = await qs.recordInspection({ room_day_id: (await rowOf('109'))!.id, criteria_scores: { dust: 100, bathroom: 0, mirror: 0, floor: 0 }, outcome: 'complete' }, kira, [photo]);
    const lv = await p.qualityVerification.findUniqueOrThrow({ where: { id: low.verification.id } });
    expect([lv.score, lv.status]).toEqual([25, 'PASSED']);
    expect((await rowOf('109'))!.cleaning_status).toBe('CLEAN');

    const hi = await qs.recordInspection({ room_day_id: (await rowOf('110'))!.id, criteria_scores: { dust: 100, bathroom: 100 }, outcome: 'rework', comment: 'Handtuch fehlt' }, kira, [photo]);
    const hv = await p.qualityVerification.findUniqueOrThrow({ where: { id: hi.verification.id } });
    expect([hv.score, hv.status]).toEqual([100, 'NEEDS_REWORK']);
    expect(hi.rework_assignment).not.toBeNull();
    expect((await rowOf('110'))!.cleaning_status).toBe('UNCLEAN');
  });

  it('SEC-01: an unknown id and another hotel\'s room get the same 403, before any room state is disclosed', async () => {
    const clean = (await rowOf('101'))!; // CLEAN: an in-scope checker would hear "not waiting"
    const msg = /^Checker must have an active assignment at the same hotel on the same day$/;
    await expect(qs.recordInspection({ room_day_id: clean.id, criteria_scores: { dust: 100 }, outcome: 'complete' }, otto, [photo])).rejects.toThrow(msg);
    await expect(qs.recordInspection({ room_day_id: 'does-not-exist', criteria_scores: { dust: 100 }, outcome: 'complete' }, otto, [photo])).rejects.toThrow(msg);
    await expect(qs.recordInspection({ room_day_id: 'does-not-exist', criteria_scores: { dust: 100 }, outcome: 'complete' }, kira, [photo])).rejects.toThrow(msg);
  });

  it('schema: legacy fields required without room_day_id, optional with it', () => {
    const base = { outcome: 'complete' };
    expect(RecordInspectionSchema.safeParse({ ...base, worker_id: 'w', room_number: '1', score: '80' }).success).toBe(false);
    expect(RecordInspectionSchema.safeParse({ ...base, assignment_id: 'a', worker_id: 'w', room_number: '1', score: '80' }).success).toBe(true);
    expect(RecordInspectionSchema.safeParse({ ...base, room_day_id: 'rd', criteria_scores: '{"dust":100}' }).success).toBe(true);
  });

  // Reported 2026-12-14: a checker opening their History after checking out
  // got "Cannot view evidence for this hotel" for inspections they recorded.
  // Last in the file: it ends Kira's shift.
  it('a checker who has checked out can still open their own inspection; others still cannot', async () => {
    const mine = await p.qualityVerification.findFirstOrThrow({ where: { verified_by_id: kira.userId, hotel_id: hotelId } });
    await p.workerAssignment.updateMany({
      where: { worker_id: kira.userId, hotel_id: hotelId },
      data: { status: 'COMPLETED', completed_at: new Date() },
    });
    await expect(qs.getVerification(mine.id, kira)).resolves.toMatchObject({ id: mine.id });
    await expect(qs.getCheck(mine.id, kira)).resolves.toMatchObject({ id: mine.id });
    // Otto did not record it and has no shift at this hotel: still refused.
    await expect(qs.getVerification(mine.id, otto)).rejects.toThrow(/Cannot view evidence for this hotel/);
  });
});

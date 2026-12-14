import { it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Owner report 2026-12-15, the inspection "deadlock": a cleaner finished a
 * room and checked out, no checker inspected it that day, and from the next
 * morning the room sat in INSPECTION forever -- off the checker's board
 * (today's rows only) and refused by id ("Checker must have an active
 * assignment at the same hotel on the same day"). Real Postgres; only object
 * storage is mocked. Fictional people and hotels, tagged and deleted.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../modules/documents/storage.js', () => ({
  getStorageClient: async () => ({ upload: async () => undefined, uploadFile: async () => undefined, getPresignedUrl: async () => 'https://signed.example/p.jpg', delete: async () => undefined }),
  generateQualityPhotoKey: (a: string, k: string, n: string) => `quality/${a}/${k}/test/${n}`,
}));

import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { QualityService } from '../modules/quality/service.js';
import { todayInCalendarTimezone } from '../lib/utils.js';

jest.setTimeout(60_000);
const p = getPrisma();
const hk = new HousekeepingService();
const qs = new QualityService();
const tag = `hkc${Date.now()}`;
const today = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
const daysAgo = (n: number) => { const d = new Date(today); d.setUTCDate(d.getUTCDate() - n); return d; };
const photo = { path: __filename, size: 10, mimeType: 'image/jpeg', originalName: 'room.jpg' };
let hotelId = '', otherHotelId = '', adminId = '';
let mira: any, kira: any, otto: any, lena: any;
const roomId: Record<string, string> = {};

const mk = (role: string, n: string) =>
  p.user.create({ data: { email: `${tag}-${n}@example.invalid`, password_hash: 'x', first_name: n, last_name: 'Beispiel', role: role as never } });
const onShift = (who: string, hotel: string, day = today) =>
  p.workerAssignment.create({ data: { worker_id: who, hotel_id: hotel, assigned_by_id: adminId, day, status: 'IN_PROGRESS', started_at: new Date(Date.now() - 3600e3) } });

/** Clean a room through the real start/finish path, check out, then age the whole record to `age` days ago. */
async function leftWaiting(num: string, age: number) {
  const shift = await onShift(mira.userId, hotelId);
  await hk.startRoom(mira, roomId[num]!);
  await hk.finishRoom(mira, roomId[num]!);
  await p.workerAssignment.update({ where: { id: shift.id }, data: { status: 'COMPLETED', completed_at: new Date(), day: daysAgo(age) } });
  const rd = await p.roomDay.findFirstOrThrow({ where: { room_id: roomId[num]!, day: today } });
  await p.roomDay.update({ where: { id: rd.id }, data: { day: daysAgo(age) } });
  await p.roomLog.update({ where: { id: rd.room_log_id! }, data: { day: daysAgo(age) } });
  return rd.id;
}

beforeAll(async () => {
  hotelId = (await p.hotel.create({ data: { name: `${tag} Seeblick`, city: 'Berlin', address: 'Probeweg 1' } })).id;
  otherHotelId = (await p.hotel.create({ data: { name: `${tag} Waldrand`, city: 'Berlin', address: 'Probeweg 2' } })).id;
  adminId = (await mk('ADMIN', 'Alma')).id;
  const mgr: any = { userId: adminId, role: 'manager', scope: { type: 'hotel', hotel_id: hotelId } };
  const [a, b, c, d] = await Promise.all([mk('WORKER', 'Mira'), mk('CHECKER', 'Kira'), mk('CHECKER', 'Otto'), mk('CHECKER', 'Lena')]);
  mira = { userId: a.id, role: 'worker' };
  kira = { userId: b.id, role: 'checker' };
  otto = { userId: c.id, role: 'checker' };
  lena = { userId: d.id, role: 'checker' };
  await hk.importRooms(mgr, hotelId, ['301', '302'].map((n) => ({ floor: '3. OG', number: n })));
  for (const r of await p.hotelRoom.findMany({ where: { hotel_id: hotelId } })) roomId[r.number] = r.id;
  await hk.setOccupancy(mgr, { hotel_id: hotelId, rooms: ['301', '302'].map((room) => ({ room, occupancy: 'DEPARTURE' as const })) });
});

afterAll(async () => {
  const hotels = [hotelId, otherHotelId];
  await p.roomLog.updateMany({ where: { hotel_id: { in: hotels } }, data: { verification_id: null } });
  await p.reworkRound.deleteMany({ where: { verification: { hotel_id: { in: hotels } } } });
  await p.qualityVerification.deleteMany({ where: { hotel_id: { in: hotels } } });
  await p.hotel.deleteMany({ where: { id: { in: hotels } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

it('a room left waiting yesterday reaches today\'s checker and can be passed; old, off-site and off-shift stay refused', async () => {
  const yesterdayRow = await leftWaiting('301', 1);
  const oldRow = await leftWaiting('302', 5);
  await onShift(kira.userId, hotelId);
  await onShift(otto.userId, otherHotelId);
  // Lena is at the right hotel but her shift was yesterday, not today.
  await onShift(lena.userId, hotelId, daysAgo(1)).then((s) => p.workerAssignment.update({ where: { id: s.id }, data: { status: 'COMPLETED' } }));

  const rooms = (await hk.board(kira, { status: 'INSPECTION' as never })).floors.flatMap((f) => f.rooms);
  expect(rooms.map((r) => [r.number, r.room_day_id, r.carried_over_from])).toEqual([['301', yesterdayRow, `${daysAgo(1).toISOString().slice(0, 10)}`]]);

  // Off-site and off-shift checkers are still refused, and the room does not move.
  await expect(qs.recordInspection({ room_day_id: yesterdayRow, criteria_scores: { dust: 100 }, outcome: 'complete' } as never, otto, [photo])).rejects.toThrow();
  await expect(qs.recordInspection({ room_day_id: yesterdayRow, criteria_scores: { dust: 100 }, outcome: 'complete' } as never, lena, [photo])).rejects.toThrow();
  // Too old to carry: refused, left for a manager.
  await expect(qs.recordInspection({ room_day_id: oldRow, criteria_scores: { dust: 100 }, outcome: 'complete' } as never, kira, [photo])).rejects.toThrow(/active assignment/);
  expect((await p.roomDay.findUniqueOrThrow({ where: { id: yesterdayRow } })).cleaning_status).toBe('INSPECTION');

  // The deadlock itself: today's checker passes yesterday's room.
  const res: any = await qs.recordInspection({ room_day_id: yesterdayRow, criteria_scores: { dust: 100 }, outcome: 'complete' } as never, kira, [photo]);
  expect((await p.roomDay.findUniqueOrThrow({ where: { id: yesterdayRow } })).cleaning_status).toBe('CLEAN');
  const v = await p.qualityVerification.findUniqueOrThrow({ where: { id: res.id ?? res.verification?.id } });
  expect(v.worker_id).toBe(mira.userId);
  expect((await hk.board(kira, { status: 'INSPECTION' as never })).floors).toEqual([]);
});

import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';

/**
 * Room assignment, ideal minutes and earned time (owner, 2026-12-15), against
 * a REAL Postgres. Every case reads the rows back: on this codebase a success
 * response has more than once meant nothing, or the wrong thing, was written.
 * Fictional people and hotels, tagged and deleted.
 */
jest.mock('../lib/logger.js', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import { getPrisma } from '../lib/db.js';
import { HousekeepingService } from '../modules/housekeeping/service.js';
import { earnedMinutes } from '../modules/housekeeping/earned-time.js';
import { attendanceService } from '../modules/attendance/service.js';
import { todayInCalendarTimezone } from '../lib/utils.js';

jest.setTimeout(90_000);
const p = getPrisma();
const hk = new HousekeepingService();
const tag = `hka${Date.now()}`;
const today = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (n: number) => { const d = new Date(today); d.setUTCDate(d.getUTCDate() + n); return d; };

type Actor = { userId: string; role: string; scope?: any };
let hotelId = '', otherHotelId = '';
let mgr: Actor, mgrOther: Actor, rmIn: Actor, rmOut: Actor;
let ada: Actor, ben: Actor, cleo: Actor, dora: Actor;
let adaShiftId = '', benShiftId = '';
const roomId: Record<string, string> = {};
const ROOMS = ['101', '102', '103', '104', '105', '106', '107', '108', '109', '110', '201', '202'];

const rowOf = (num: string, day = today) => p.roomDay.findFirst({ where: { room_id: roomId[num]!, day } });
const mk = (role: string, n: string) =>
  p.user.create({ data: { email: `${tag}-${n}@example.invalid`, password_hash: 'x', first_name: n, last_name: 'Beispiel', role: role as never } });
async function shift(who: string, opts: { day?: Date; status?: string; hotel?: string } = {}) {
  const status = opts.status ?? 'IN_PROGRESS';
  return p.workerAssignment.create({
    data: {
      worker_id: who, hotel_id: opts.hotel ?? hotelId, assigned_by_id: mgr.userId, day: opts.day ?? today,
      status: status as never, started_at: status === 'IN_PROGRESS' ? new Date(Date.now() - 3600e3) : null,
    },
  });
}
/** Start then finish through the real path, with the start backdated so actual minutes are real. */
async function clean(who: Actor, num: string, minutesAgo = 20) {
  await hk.startRoom(who, roomId[num]!);
  const row = (await rowOf(num))!;
  await p.roomDay.update({ where: { id: row.id }, data: { cleaning_started_at: new Date(Date.now() - minutesAgo * 60_000) } });
  await hk.finishRoom(who, roomId[num]!);
}

beforeAll(async () => {
  const group = await p.hotelGroup.create({ data: { name: `${tag} Gruppe` } });
  const h = await p.hotel.create({ data: { name: `${tag} Seeblick`, city: 'Berlin', address: 'Probeweg 1', hotel_group_id: group.id } });
  const h2 = await p.hotel.create({ data: { name: `${tag} Waldrand`, city: 'Berlin', address: 'Probeweg 2' } });
  hotelId = h.id;
  otherHotelId = h2.id;
  const admin = await mk('ADMIN', 'Alma');
  mgr = { userId: admin.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotelId } };
  mgrOther = { userId: admin.id, role: 'manager', scope: { type: 'hotel', hotel_id: otherHotelId } };
  rmIn = { userId: admin.id, role: 'regional_manager', scope: { type: 'hotel_group', hotel_group_id: group.id } };
  rmOut = { userId: admin.id, role: 'regional_manager', scope: { type: 'hotel_group', hotel_group_id: 'no-such-group' } };
  const [a, b, c, d] = await Promise.all([mk('WORKER', 'Ada'), mk('WORKER', 'Ben'), mk('CHECKER', 'Cleo'), mk('WORKER', 'Dora')]);
  ada = { userId: a.id, role: 'worker' };
  ben = { userId: b.id, role: 'worker' };
  cleo = { userId: c.id, role: 'checker' };
  dora = { userId: d.id, role: 'worker' };
  adaShiftId = (await shift(ada.userId)).id;
  benShiftId = (await shift(ben.userId)).id;
  await shift(cleo.userId);
  await hk.importRooms(mgr, hotelId, ROOMS.map((n) => ({ floor: n.startsWith('1') ? '1. OG' : '2. OG', number: n })));
  for (const r of await p.hotelRoom.findMany({ where: { hotel_id: hotelId } })) roomId[r.number] = r.id;
  await hk.setOccupancy(mgr, { hotel_id: hotelId, rooms: ROOMS.map((room) => ({ room, occupancy: 'DEPARTURE' as const })) });
});

afterAll(async () => {
  await p.hotel.deleteMany({ where: { id: { in: [hotelId, otherHotelId] } } });
  await p.hotelGroup.deleteMany({ where: { name: { startsWith: tag } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
});

describe('room assignment (real database)', () => {
  it('assigns rooms to a cleaner on shift; the board shows them as theirs', async () => {
    const res = await hk.assignRooms(mgr, { hotel_id: hotelId, rooms: ['101', '102', '103', '104'], worker_id: ada.userId });
    expect(res.assigned).toEqual(['101', '102', '103', '104']);
    expect((await rowOf('101'))!.assigned_to_id).toBe(ada.userId);
    expect((await rowOf('101'))!.assigned_by_id).toBe(mgr.userId);
    const mine = (await hk.board(ada, {})).floors.flatMap((f) => f.rooms).find((r) => r.number === '101')!;
    expect(mine).toMatchObject({ assigned_to_me: true, assignee_on_shift: true, assigned_to: { id: ada.userId, name: 'Ada Beispiel' } });
    const forBen = (await hk.board(ben, {})).floors.flatMap((f) => f.rooms).find((r) => r.number === '101')!;
    expect(forBen.assigned_to_me).toBe(false);
  });

  it('the manager board lists exactly the cleaners assignRooms accepts; workers and checkers get none', async () => {
    // Cleo (checker) and Dora (no shift) are refused by assignRooms, so the
    // picker must not offer them either.
    const board = await hk.board(mgr, { hotel_id: hotelId });
    expect(board.staff).toEqual([
      { id: ada.userId, name: 'Ada Beispiel' },
      { id: ben.userId, name: 'Ben Beispiel' },
    ]);
    expect(board.default_room_minutes).toBe(30);
    expect((await hk.board(ada, {})).staff).toEqual([]);
    expect((await hk.board(cleo, {})).staff).toEqual([]);
  });

  it('only the assignee may start a reserved room; open rooms stay open', async () => {
    await expect(hk.startRoom(ben, roomId['101']!)).rejects.toThrow(/assigned to Ada Beispiel/);
    expect((await rowOf('101'))!.cleaning_status).toBe('UNCLEAN');
    await hk.startRoom(ben, roomId['110']!); // unassigned: anyone on shift
    expect((await rowOf('110'))!.cleaned_by_id).toBe(ben.userId);
    await hk.cancelStart(ben, roomId['110']!);
  });

  it('refuses: someone without a shift, a checker, an unknown room is reported, a started room is skipped', async () => {
    await expect(hk.assignRooms(mgr, { hotel_id: hotelId, rooms: ['105'], worker_id: dora.userId })).rejects.toThrow(/no shift/);
    await expect(hk.assignRooms(mgr, { hotel_id: hotelId, rooms: ['105'], worker_id: cleo.userId })).rejects.toThrow(/only be assigned to a cleaner/);
    await hk.startRoom(ben, roomId['106']!);
    const res = await hk.assignRooms(mgr, { hotel_id: hotelId, rooms: ['106', '999', '105'], worker_id: ada.userId });
    expect(res.assigned).toEqual(['105']);
    expect(res.skipped).toEqual([{ room: '106', reason: 'Ben Beispiel is cleaning it' }]);
    expect(res.unknown).toEqual(['999']);
    expect((await rowOf('106'))!.assigned_to_id).toBeNull();
    await hk.cancelStart(ben, roomId['106']!);
  });

  it('scope: another hotel\'s manager and an RM outside the group are refused; an RM in the group may assign', async () => {
    await expect(hk.assignRooms(mgrOther, { hotel_id: hotelId, rooms: ['107'], worker_id: ada.userId })).rejects.toThrow();
    await expect(hk.assignRooms(rmOut, { hotel_id: hotelId, rooms: ['107'], worker_id: ada.userId })).rejects.toThrow();
    await expect(hk.assignRooms(ada, { hotel_id: hotelId, rooms: ['107'], worker_id: ada.userId })).rejects.toThrow();
    const r = await hk.assignRooms(rmIn, { hotel_id: hotelId, rooms: ['107'], worker_id: ben.userId });
    expect(r.assigned).toEqual(['107']);
    expect((await rowOf('107'))!.assigned_to_id).toBe(ben.userId);
  });

  it('move and unassign before anyone starts', async () => {
    await hk.assignRooms(mgr, { hotel_id: hotelId, rooms: ['107'], worker_id: ada.userId });
    expect((await rowOf('107'))!.assigned_to_id).toBe(ada.userId);
    await hk.assignRooms(mgr, { hotel_id: hotelId, rooms: ['107'], action: 'unassign' });
    expect((await rowOf('107'))!.assigned_to_id).toBeNull();
  });

  it('race: assign and Start on the same room at once -- exactly one wins, and the row agrees', async () => {
    for (const num of ['108', '109']) {
      const [assign, start] = await Promise.allSettled([
        hk.assignRooms(mgr, { hotel_id: hotelId, rooms: [num], worker_id: ada.userId }),
        hk.startRoom(ben, roomId[num]!),
      ]);
      const row = (await rowOf(num))!;
      const assigned = assign.status === 'fulfilled' && assign.value.assigned.includes(num);
      const started = start.status === 'fulfilled';
      expect(assigned !== started).toBe(true);
      if (started) {
        expect(row).toMatchObject({ cleaned_by_id: ben.userId, assigned_to_id: null, cleaning_status: 'IN_PROGRESS' });
        await hk.cancelStart(ben, roomId[num]!);
      } else {
        expect(row).toMatchObject({ assigned_to_id: ada.userId, cleaned_by_id: null, cleaning_status: 'UNCLEAN' });
      }
    }
  });

  it('a cancelled or checked-out assignee no longer holds the room -- it opens to everyone (no deadlock)', async () => {
    await hk.assignRooms(mgr, { hotel_id: hotelId, rooms: ['201'], worker_id: ada.userId });
    await expect(hk.startRoom(ben, roomId['201']!)).rejects.toThrow(/assigned to Ada/);
    await p.workerAssignment.update({ where: { id: adaShiftId }, data: { status: 'CANCELLED' } });
    const board = (await hk.board(ben, {})).floors.flatMap((f) => f.rooms).find((r) => r.number === '201')!;
    expect(board.assignee_on_shift).toBe(false);
    await hk.startRoom(ben, roomId['201']!);
    expect((await rowOf('201'))!.cleaned_by_id).toBe(ben.userId);
    await hk.cancelStart(ben, roomId['201']!);
    await p.workerAssignment.update({ where: { id: adaShiftId }, data: { status: 'IN_PROGRESS' } });
  });

  it('copy yesterday -> tomorrow: only to cleaners on shift that day; never overwrites', async () => {
    const tomorrow = plus(1);
    await hk.assignRooms(mgr, { hotel_id: hotelId, rooms: ['202'], worker_id: ben.userId });
    await shift(ada.userId, { day: tomorrow, status: 'CONFIRMED' });
    const res = await hk.copyAssignments(mgr, { hotel_id: hotelId, from_day: iso(today), to_day: iso(tomorrow) });
    const adaGot = res.assigned.find((a) => a.worker_id === ada.userId)!.rooms;
    expect(adaGot).toEqual(expect.arrayContaining(['101', '102', '103', '104', '105']));
    // Ben has no shift tomorrow: his room is skipped, with the reason.
    expect(res.skipped).toContainEqual({ room: '202', reason: 'Ben Beispiel has no shift that day' });
    expect((await rowOf('202', tomorrow))?.assigned_to_id ?? null).toBeNull();
    expect((await rowOf('101', tomorrow))!.assigned_to_id).toBe(ada.userId);
    const again = await hk.copyAssignments(mgr, { hotel_id: hotelId, from_day: iso(today), to_day: iso(tomorrow) });
    expect(again.assigned.flatMap((a) => a.rooms)).toEqual([]);
    expect(again.skipped.every((s) => /already assigned|no shift/.test(s.reason))).toBe(true);
    await expect(hk.copyAssignments(mgr, { hotel_id: hotelId, from_day: iso(today), to_day: iso(plus(-1)) })).rejects.toThrow(/today up to/);
  });
});

describe('ideal minutes and earned time (real database)', () => {
  it('finish records actual and the ideal frozen at that moment; later edits do not change it', async () => {
    await hk.setRoomMinutes(mgr, { hotel_id: hotelId, minutes: 45, rooms: ['101'] });
    await hk.setRoomMinutes(mgr, { hotel_id: hotelId, minutes: 25, as_default: true });
    expect((await p.hotel.findUniqueOrThrow({ where: { id: hotelId } })).default_room_minutes).toBe(25);
    await clean(ada, '101', 40);
    await clean(ada, '102', 20); // no own time -> hotel default 25
    const r101 = (await rowOf('101'))!;
    expect(r101.ideal_minutes_snapshot).toBe(45);
    expect(r101.actual_minutes).toBeGreaterThanOrEqual(39);
    expect(r101.actual_minutes).toBeLessThanOrEqual(41);
    expect((await rowOf('102'))!.ideal_minutes_snapshot).toBe(25);

    await hk.setRoomMinutes(mgr, { hotel_id: hotelId, minutes: 90, all_rooms: true });
    expect((await rowOf('101'))!.ideal_minutes_snapshot).toBe(45);
    const e = await earnedMinutes(p, { worker_id: ada.userId, hotel_id: hotelId, day: today });
    expect(e).toEqual({ earned_minutes: 70, room_minutes: 70, break_minutes: 0, rooms_finished: 2 });
    // The board shows the frozen time for a finished room and the new one for the rest.
    const rooms = (await hk.board(mgr, { hotel_id: hotelId })).floors.flatMap((f) => f.rooms);
    expect(rooms.find((r) => r.number === '101')!.ideal_minutes).toBe(45);
    expect(rooms.find((r) => r.number === '103')!.ideal_minutes).toBe(90);
  });

  it('a manager re-clean never takes earned minutes off the cleaner, and the redo earns nothing twice', async () => {
    // Review 2026-12-15: earned time was summed from RoomDay.cleaned_by_id,
    // which the manager re-clean clears -- so the cleaner lost the room's
    // minutes on a shift already over. It is now frozen on their RoomLog.
    const before = await earnedMinutes(p, { worker_id: ada.userId, hotel_id: hotelId, day: today });
    const finished = await p.roomDay.findFirst({ where: { hotel_id: hotelId, day: today, cleaned_by_id: ada.userId, room_log_id: { not: null } } });
    const num = (await p.hotelRoom.findUnique({ where: { id: finished!.room_id } }))!.number;
    expect((await p.roomLog.findUnique({ where: { id: finished!.room_log_id! } }))!.ideal_minutes).not.toBeNull();

    await hk.setStatus(mgr, roomId[num]!, { status: 'UNCLEAN' as never });
    expect((await rowOf(num))!.cleaned_by_id).toBeNull();
    expect(await earnedMinutes(p, { worker_id: ada.userId, hotel_id: hotelId, day: today })).toEqual(before);

    // Ada redoes it: the day's log is reused, so nothing is counted twice.
    await clean(ada, num, 5);
    expect((await rowOf(num))!.room_log_id).toBe(finished!.room_log_id);
    expect(await earnedMinutes(p, { worker_id: ada.userId, hotel_id: hotelId, day: today })).toEqual(before);
  });

  it("a worker sees actual minutes on their own rooms only; a checker sees everyone's", async () => {
    const mineFinished = await p.roomDay.findFirst({ where: { hotel_id: hotelId, day: today, cleaned_by_id: ada.userId, actual_minutes: { not: null } } });
    const num = (await p.hotelRoom.findUnique({ where: { id: mineFinished!.room_id } }))!.number;
    const find = async (who: Actor) => (await hk.board(who, {})).floors.flatMap((f) => f.rooms).find((r) => r.number === num)!;
    expect((await find(ada)).actual_minutes).toBe(mineFinished!.actual_minutes);
    expect((await find(ben)).actual_minutes).toBeNull();
    expect((await find(cleo)).actual_minutes).toBe(mineFinished!.actual_minutes);
    // The ideal is the room's, not a person's: everyone sees it.
    expect((await find(ben)).ideal_minutes).toBe((await find(ada)).ideal_minutes);
  });

  it('a room earns once: finishing it again is refused and earns nothing extra', async () => {
    // A redo goes through the checker's send-back (rework), which keeps the
    // cleaner and the frozen minutes; the manager re-open is refused above.
    const before = await earnedMinutes(p, { worker_id: ada.userId, hotel_id: hotelId, day: today });
    await expect(hk.finishRoom(ada, roomId['102']!)).rejects.toThrow();
    await expect(hk.startRoom(ada, roomId['102']!)).rejects.toThrow();
    expect((await rowOf('102'))!.ideal_minutes_snapshot).toBe(25);
    expect(await earnedMinutes(p, { worker_id: ada.userId, hotel_id: hotelId, day: today })).toEqual(before);
  });

  it('break: +30 only when over 4 h; shown on the attendance record beside clock time', async () => {
    // 103, 104 at 90 min each: 70 + 180 = 250 > 240 -> 280.
    await clean(ada, '103');
    await clean(ada, '104');
    const e = await earnedMinutes(p, { worker_id: ada.userId, hotel_id: hotelId, day: today });
    expect(e).toEqual({ earned_minutes: 280, room_minutes: 250, break_minutes: 30, rooms_finished: 4 });

    await p.attendance.create({
      data: { assignment_id: adaShiftId, worker_id: ada.userId, hotel_id: hotelId, status: 'PRESENT', check_in_at: new Date(Date.now() - 8 * 3600e3), check_out_at: new Date(), minutes_worked: 480 },
    });
    const list = await attendanceService.list({ page: 1, per_page: 50 } as never, { userId: ada.userId, role: 'worker' } as never);
    const rec = (list as any).data.find((r: any) => r.assignment_id === adaShiftId);
    expect(rec).toMatchObject({ minutes_worked: 480, earned_minutes: 280, earned_room_minutes: 250, earned_break_minutes: 30, rooms_finished: 4 });
  });

  it('minutes are validated and scoped', async () => {
    await expect(hk.setRoomMinutes(mgr, { hotel_id: hotelId, minutes: 0, all_rooms: true })).rejects.toThrow(/1 to 600/);
    await expect(hk.setRoomMinutes(mgr, { hotel_id: hotelId, minutes: 601, all_rooms: true })).rejects.toThrow(/1 to 600/);
    await expect(hk.setRoomMinutes(mgr, { hotel_id: hotelId, minutes: 30 })).rejects.toThrow(/which rooms/);
    await expect(hk.setRoomMinutes(mgr, { hotel_id: hotelId, minutes: 30, floor: 'Keller' })).rejects.toThrow(/no floor/);
    await expect(hk.setRoomMinutes(mgrOther, { hotel_id: hotelId, minutes: 30, all_rooms: true })).rejects.toThrow();
    await expect(hk.setRoomMinutes(ada, { hotel_id: hotelId, minutes: 30, all_rooms: true })).rejects.toThrow();
    const r = await hk.setRoomMinutes(mgr, { hotel_id: hotelId, minutes: 35, floor: '2. og' });
    expect(r.rooms_updated).toBe(2);
    expect((await p.hotelRoom.findUniqueOrThrow({ where: { id: roomId['201']! } })).ideal_minutes).toBe(35);
  });

  it('an unassigned hotel works exactly as before (open pick, no minutes needed)', async () => {
    void benShiftId;
    await clean(ben, '110');
    expect((await rowOf('110'))!).toMatchObject({ cleaning_status: 'INSPECTION', cleaned_by_id: ben.userId, assigned_to_id: null });
  });
});

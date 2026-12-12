// Data-layer check for the room board (ADR-076), against a LOCAL database:
//   npx tsx scripts/room-board-data-check.ts
// Fictional data only; deletes what it creates. Never point at production.
import { getPrisma } from '../src/lib/db.js';
import { housekeepingService as hk } from '../src/modules/housekeeping/service.js';
import { todayInCalendarTimezone } from '../src/lib/utils.js';

const p = getPrisma();
const tag = `hk${Date.now()}`;
const day = new Date(`${todayInCalendarTimezone()}T00:00:00.000Z`);
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); };
const rejects = async (f: () => Promise<unknown>, re: RegExp, m: string) => {
  try { await f(); ok(false, `${m} (no error)`); } catch (e) { ok(re.test((e as Error).message), `${m} -> ${(e as Error).message}`); }
};

async function main() {
  const mk = (role: string, n: string) => p.user.create({ data: { email: `${tag}-${n}@example.invalid`, password_hash: 'x', first_name: n, last_name: 'Testperson', role: role as never } });
  const hotelA = await p.hotel.create({ data: { name: `${tag} Hotel East`, city: 'Berlin', address: 'Teststr. 1' } });
  const hotelB = await p.hotel.create({ data: { name: `${tag} Hotel West`, city: 'Berlin', address: 'Teststr. 2' } });
  const admin = await mk('ADMIN', 'Ada');
  const w1 = await mk('WORKER', 'Mira');
  const w2 = await mk('WORKER', 'Jonas');
  const w3 = await mk('WORKER', 'Notcheckedin');
  const chk = await mk('CHECKER', 'Kira');
  const shift = (w: string, started: boolean) => p.workerAssignment.create({ data: { worker_id: w, hotel_id: hotelA.id, assigned_by_id: admin.id, day, status: started ? 'IN_PROGRESS' : 'CONFIRMED', started_at: started ? new Date(Date.now() - 3600e3) : null } });
  await shift(w1.id, true); await shift(w2.id, true); await shift(w3.id, false);
  await p.workerAssignment.create({ data: { worker_id: chk.id, hotel_id: hotelA.id, assigned_by_id: admin.id, day, status: 'IN_PROGRESS', started_at: new Date(Date.now() - 3600e3) } });

  const A = { userId: admin.id, role: 'admin', scope: null };
  const MgrA = { userId: admin.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotelA.id } } as never;
  const MgrB = { userId: admin.id, role: 'manager', scope: { type: 'hotel', hotel_id: hotelB.id } } as never;
  const W1 = { userId: w1.id, role: 'worker' }, W2 = { userId: w2.id, role: 'worker' }, W3 = { userId: w3.id, role: 'worker' };
  const C = { userId: chk.id, role: 'checker' };

  // Setup
  const imp = await hk.importRooms(MgrA, hotelA.id, [
    { floor: '1. OG', number: '101' }, { floor: '1. OG', number: '102' }, { floor: '2. OG', number: '201' }, { floor: '2. OG', number: '202' }, { floor: '1. OG', number: '101' },
  ]);
  ok(imp.created === 4 && imp.floors === 2, `import creates 4 rooms on 2 floors (dup line folded): ${JSON.stringify(imp)}`);
  const again = await hk.importRooms(MgrA, hotelA.id, [{ floor: '2. OG', number: ' 101 ' }]);
  ok(again.created === 0 && again.updated === 1, 're-import moves an existing room, no duplicate');
  ok((await p.hotelRoom.count({ where: { hotel_id: hotelA.id } })) === 4, 'DB: still 4 rooms');
  await rejects(() => hk.importRooms(MgrB, hotelA.id, [{ floor: 'x', number: '1' }]), /scope/, 'manager of another hotel cannot import');
  await rejects(() => hk.importRooms(W1, hotelA.id, [{ floor: 'x', number: '1' }]), /managers/, 'worker cannot import');

  // Occupancy
  const occ = await hk.setOccupancy(MgrA, { hotel_id: hotelA.id, rooms: [
    { room: '101', occupancy: 'DEPARTURE' }, { room: '102', occupancy: 'STAYOVER' }, { room: '201', occupancy: 'VACANT' }, { room: '999', occupancy: 'DEPARTURE' } ] });
  ok(occ.updated === 3 && occ.marked_unclean === 2 && occ.unknown.join() === '999', `occupancy: 3 set, 2 unclean, 999 unknown: ${JSON.stringify(occ)}`);
  const r101 = await p.hotelRoom.findFirstOrThrow({ where: { hotel_id: hotelA.id, room_key: '101' } });
  const r102 = await p.hotelRoom.findFirstOrThrow({ where: { hotel_id: hotelA.id, room_key: '102' } });
  const r201 = await p.hotelRoom.findFirstOrThrow({ where: { hotel_id: hotelA.id, room_key: '201' } });
  ok((await p.roomDay.findFirst({ where: { room_id: r101.id, day } }))?.cleaning_status === 'UNCLEAN', 'DB: 101 UNCLEAN');
  ok((await p.roomDay.findFirst({ where: { room_id: r201.id, day } }))?.cleaning_status === 'CLEAN', 'DB: 201 (vacant) stays CLEAN');

  // Board scope
  const bw = await hk.board(W1, {});
  ok(bw.hotel?.id === hotelA.id && bw.floors.length === 2, 'worker board opens their one hotel automatically');
  await rejects(() => hk.board(W1, { hotel_id: hotelB.id }), /scope/, 'worker cannot open another hotel board');
  await rejects(() => hk.board(MgrB, { hotel_id: hotelA.id }), /scope/, 'manager cannot open another hotel board');

  // Start / claim
  await rejects(() => hk.startRoom(W3, r101.id), /Check in/, 'not checked in -> cannot start');
  await rejects(() => hk.startRoom(W1, r201.id), /does not need cleaning/, 'cannot start a clean room');
  await hk.startRoom(W1, r101.id);
  await rejects(() => hk.startRoom(W2, r101.id), /being cleaned by Mira Testperson/, 'second cleaner told who has it');
  ok((await hk.startRoom(W1, r101.id)).cleaning_status === 'IN_PROGRESS', 'repeat Start by the same cleaner is harmless');
  await rejects(() => hk.finishRoom(W2, r101.id), /Start room/, 'another cleaner cannot finish it');

  // Cancel releases
  await hk.startRoom(W2, r102.id);
  await hk.cancelStart(W2, r102.id);
  const d102 = await p.roomDay.findFirstOrThrow({ where: { room_id: r102.id, day } });
  ok(d102.cleaning_status === 'UNCLEAN' && d102.cleaned_by_id === null, 'DB: cancel releases the claim');

  // Finish -> RoomLog
  const fin = await hk.finishRoom(W1, r101.id);
  const d101 = await p.roomDay.findFirstOrThrow({ where: { room_id: r101.id, day } });
  const logs = await p.roomLog.findMany({ where: { hotel_id: hotelA.id, room_key: '101' } });
  ok(d101.cleaning_status === 'INSPECTION' && d101.room_log_id === fin.room_log_id, 'DB: 101 INSPECTION, linked to its log');
  ok(logs.length === 1 && logs[0]!.worker_id === w1.id, 'DB: exactly one RoomLog for 101, by the cleaner');

  // Re-saving occupancy does not undo work
  await hk.setOccupancy(MgrA, { hotel_id: hotelA.id, rooms: [{ room: '101', occupancy: 'DEPARTURE' }] });
  ok((await p.roomDay.findFirstOrThrow({ where: { room_id: r101.id, day } })).cleaning_status === 'INSPECTION', 'DB: re-saved occupancy leaves a finished room alone');

  // Typed-log conflict surfaces and leaves room in progress
  await p.roomLog.create({ data: { assignment_id: (await p.workerAssignment.findFirstOrThrow({ where: { worker_id: w2.id } })).id, hotel_id: hotelA.id, worker_id: w2.id, day, room_number: '102', room_key: '102' } });
  await hk.startRoom(W1, r102.id);
  await rejects(() => hk.finishRoom(W1, r102.id), /already logged today by Jonas/, 'finish refused when room typed by someone else');
  ok((await p.roomDay.findFirstOrThrow({ where: { room_id: r102.id, day } })).cleaning_status === 'IN_PROGRESS', 'DB: refused finish leaves room IN_PROGRESS');

  // Checker board filter
  const bc = await hk.board(C, { status: 'INSPECTION' });
  ok(bc.floors.flatMap((f) => f.rooms).map((r) => r.number).join() === '101', 'checker sees only 101 waiting for inspection');

  // Status rules
  await rejects(() => hk.setStatus(C, r201.id, { status: 'CLEAN' }), /checking/, 'checker cannot set CLEAN directly');
  await rejects(() => hk.setStatus(W1, r201.id, { status: 'OUT_OF_ORDER' }), /do not disturb/, 'worker cannot set out of order');
  await rejects(() => hk.setStatus(MgrA, r201.id, { status: 'INSPECTION' }), /starting or finishing/, 'nobody sets INSPECTION by hand');
  await hk.setStatus(W2, r201.id, { status: 'DND' });
  await hk.setStatus(MgrA, r102.id, { status: 'OUT_OF_ORDER' });
  const d102b = await p.roomDay.findFirstOrThrow({ where: { room_id: r102.id, day } });
  ok(d102b.cleaning_status === 'OUT_OF_ORDER' && d102b.cleaned_by_id === null, 'DB: manager override releases a claim');
  const ev = await p.roomStatusEvent.count({ where: { room_day: { hotel_id: hotelA.id } } });
  ok(ev >= 8, `DB: status events written (${ev})`);

  const seed = await hk.seedFromHistory(A, hotelA.id);
  ok(seed.rooms.length === 0, 'seed from history: logged 101/102 already on the board');
  const ready = await hk.readiness(MgrA);
  ok(ready.total === 1 && ready.ready === 1, `readiness for a hotel manager: ${ready.ready}/${ready.total}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  // Clean up fictional data (cascades from hotel).
  await p.hotel.deleteMany({ where: { id: { in: [hotelA.id, hotelB.id] } } });
  await p.user.deleteMany({ where: { email: { startsWith: tag } } });
  await p.$disconnect();
  process.exit(fail ? 1 : 0);
}
main().catch(async (e) => { console.error(e); process.exit(1); });

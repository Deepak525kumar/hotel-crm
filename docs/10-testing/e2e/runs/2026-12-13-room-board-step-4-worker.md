# 2026-12-13: Room board step 4, worker app and Orla cleaner tools

## Owner decisions
- "approve the three Orla worker tools": housekeeping.my_rooms_today, start_room, finish_room (APPROVED_2026_12_13_ROOM_BOARD_WORKER).

## What shipped
- **Worker app Rooms tab:**
  - It shows the board when `FEATURE_ROOM_BOARD` is on and the worker's checked-in shift is at a hotel with a room list. Otherwise it shows the old typed screen, moved unedited to `components/TypedRoomsScreen.tsx`.
  - Order: the worker's rooms in progress, then departures, then stayovers, then the rest by floor.
- **Room detail** `app/room/[id].tsx`:
  - Start and "Do not disturb" on an unclaimed room that needs cleaning.
  - Finish (confirmed) and "Undo start" on the worker's own room.
  - The server's refusal is shown word for word, e.g. "being cleaned by <name>".
- **Orla tools** (worker only; rooms:read / rooms:write, which WORKER holds):
  - `my_rooms_today`: read-only.
  - `start_room`: unconfirmed, undone by Undo start.
  - `finish_room`: confirmed.
  - The hotel comes from the worker's own live shift, and the room number is matched against that hotel's room list. Writes are recorded with source ORLA (`startRoom` / `finishRoom` gained an optional source argument, default APP).
- **`rooms.log_cleaned`** ("done with 214") now finishes a room the worker started on the board through the board's Finish. A bare room log would have left the room "being cleaned" and out of the checker's queue. `finish_room` falls back to the typed log when the board does not apply, so the two give the same result. Routing accepts either for "done with N"; finish_room additionally asks to confirm.

## Defect found and fixed
- **Typed room log let a colleague take a room in progress.** The old typed path (`roomService.logRoom`, used by the old app screen and Orla) accepted room 102 from Ben while Ada had it IN_PROGRESS on the board, crediting the wrong cleaner.
- It now refuses with "Room 102 is being cleaned by Ada Beispiel". The claimant's own Finish still passes.
- Found by `chatbot-housekeeping-worker-tools.db.test.ts`.

## Evidence
- Real Postgres: `chatbot-housekeeping-worker-tools.db.test.ts`, 6 tests. They check:
  - the ORLA source on events;
  - exactly one RoomLog per finish;
  - the colleague refusal;
  - not-on-shift and unknown rooms;
  - "done" via log_cleaned.
- Live routing: 133/135. The misses are "list my checkers" (unrelated) and one run where "Zimmer 118 fertig" went to finish_room, which is now an accepted, equivalent route.
- Gates:
  - backend 5116 tests;
  - frontend 294 tests and build OK;
  - worker 443, checker 395, manager 257;
  - typecheck and lint 0 errors everywhere.

## Knowingly untested
- **Device:** nothing ran on a device or simulator. Not checked: 320pt layout, RTL (ar/ur), dark mode, pull-to-refresh, the Finish dialog.
- **Network failure at launch:** if the board request fails at launch, the old typed screen shows until a later successful load (deliberate fallback).
- **No route-target test** exists in worker-app for `/room/[id]`; only a component test checks the push target.
- **"Do not disturb"** can be set but not undone in the app (the server allows undo).
- **Release:** the worker app needs a new binary (no OTA).

## Rollback
- Turn `FEATURE_ROOM_BOARD` off (env-edit.sh), and the old screen returns.
- Backend: `rollback.sh` (no migration).
- Code: revert the commit.

## Hardening pass (independent reviews, same day)
- **Security: PASS.** No exploitable cross-hotel, IDOR or authorization-from-arguments issue.
- **Fixed** (SEC-RB4-01 = correctness M3): the unconfirmed `rooms.log_cleaned` ran the board Finish that `finish_room` asks to confirm. For a room the worker started on the board it now writes nothing and replies "Say 'finish room 214' and confirm". The approved confirmation stands.
- **Fixed, M1:** `finish_room` fell back to a typed log on any refusal. It wrote "0214", "214-216" or a misheard number as rooms of that literal name, dodging the one-log-per-room block and the claim guard. It now falls back only when the board does not apply at all. Unknown rooms, ranges, unstarted rooms and colleagues' rooms are refused by name.
- **Fixed, M2:** the board check now runs before log_cleaned's Berlin-today shift lookup, so a night shift's 00:30 "214 fertig" is no longer refused as "no shift today".
- **Fixed, L1:** a failed first board load (network or 5xx) used to drop silently to the typed screen. It now shows "Failed to load" with Retry, using existing strings, so no new locale keys. A 4xx still means no board, and the typed screen stands.
- **Fixed, L2:** the claim-guard refusal now tells the worker to ask the manager to release an abandoned room.
- **Not a defect:** the reviewer said a re-clean by a different worker could never be finished. It can: `room_log_id` is never cleared, so Finish reuses the day's log (one log per room per day, owner decision).
- **Test flake fixed:** the cleaner-tools test read status events without an order and took the last one. Postgres gives no order, so the test failed intermittently in the full suite. It now finds the event by its target status.
- **New real-DB tests:** "done" points to finish and writes nothing; unknown rooms and ranges write no log. That file now has 7 tests.
- **Gates:** backend 5117, worker 443; typecheck and lint 0 errors.

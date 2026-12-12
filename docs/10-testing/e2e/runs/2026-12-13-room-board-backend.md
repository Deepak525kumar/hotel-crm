# 2026-12-13 — Room board backend (step 1 of ROOM_BOARD_PLAN)

[ADR-076](../../../14-governance/architecture-decisions/ADR-076-room-board-and-daily-room-state.md),
[plan](../../../implementation/ROOM_BOARD_PLAN.md).

## Built

- Migration `20261212205238_room_board`: `HotelFloor`, `HotelRoom`, `RoomDay`,
  `RoomStatusEvent` + 4 enums. Additions only (checked statement by statement);
  `down.sql` beside it. **Up → down → up tested on local Postgres** (4 tables,
  0 after down, 4 again; `migrate status` clean).
- Module `backend/src/modules/housekeeping/` mounted at `/api/v1/housekeeping`:
  setup (readiness, list, bulk import, seed-from-history draft, edit room),
  `GET /board`, `PUT /occupancy`, worker `start` / `cancel` / `finish`,
  `PATCH /rooms/:id/status`. Finish writes the RoomLog through the existing
  `RoomService.logRoom`.
- `FEATURE_ROOM_BOARD` (default off) and public `GET /api/v1/features`
  → `{ room_board }`. Not a route gate.
- Retention: `RoomDay` swept on the 10-year operational window (events cascade).

## Data-layer verification (local Postgres, fictional data)

`npx tsx backend/scripts/room-board-data-check.ts`: **30 passed, 0 failed**, each read back from the DB:
import idempotent (duplicate line folded, re-import moves not duplicates);
out-of-scope manager and worker refused; occupancy → UNCLEAN only for
departure/stayover, unknown numbers reported not created; worker board opens
their one hotel, other hotels 403; not-checked-in cannot start; clean room
cannot start; second cleaner told the holder's name; cancel releases;
finish → INSPECTION + exactly one RoomLog by the cleaner; re-saved occupancy
does not undo a finished room; a room already typed by another worker →
finish refused with their name, room stays IN_PROGRESS; checker filter shows
only INSPECTION; checker cannot set CLEAN, worker cannot set out-of-order,
nobody sets INSPECTION by hand; manager override releases a claim; status
events written; seed-from-history and readiness correct.

Gates: backend tsc clean, lint 0 errors, **5031 tests pass** (new:
`housekeeping-routes.test.ts`, RoomDay sweep case).

## Knowingly untested here

- **Two Starts at the same instant.** Claim is one conditional `UPDATE`
  (Postgres re-checks the row under lock), tested sequentially only.
- **Finish's two writes are not one transaction**: `logRoom` then the RoomDay
  update. If the second fails, the RoomLog exists (counts correct) and the
  room stays IN_PROGRESS; a retry is refused by the RoomLog block. Recovery:
  manager sets the status. Acceptable for now; revisit if seen.
- Over HTTP: route gates are pinned by a static test, not exercised end to end.
- Inspection (`room_day_id`, checkbox score) is step 5; nothing sets CLEAN
  from a check yet.
- A hotel with no checkers (auto-clean setting) is not built.
- `MODULE_SPEC` for housekeeping not yet written.

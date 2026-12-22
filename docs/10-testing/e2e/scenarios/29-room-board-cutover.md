# Scenario 29: Room board, end to end, and the cutover switch

Covers ROOM_BOARD_PLAN steps 1–6 as one flow on real data:
- manager setup and occupancy (app and Orla);
- cleaner start and finish;
- checker clean or send back;
- rework back to inspection;
- the `FEATURE_ROOM_BOARD` switch retiring the typed Orla tools.

Governing records: ADR-076, `docs/implementation/ROOM_BOARD_PLAN.md`, `docs/ops/ROOM_BOARD_CUTOVER.md`.

**Status:** New scenario, added 2026-12-13. **Partly run on production 2026-12-20** (setup, occupancy, checker verification, rework, Orla room answer). Steps outside that run stay open. Every step has a real-Postgres test behind it:
- `housekeeping-board.db.test.ts`
- `housekeeping-inspection.db.test.ts`
- `chatbot-housekeeping-tools.db.test.ts`
- `chatbot-housekeeping-worker-tools.db.test.ts`
- `shift-summary-derived.db.test.ts`
- `chatbot-room-board-cutover.test.ts`

Those tests are not a substitute for this run.

## Preconditions

- A fictional test hotel with a manager, two workers and a checker, all on a shift today, the workers and checker checked in.
- `FEATURE_ROOM_BOARD` ON, and new binaries of the worker and checker apps.
- Daily-access consent granted for every non-admin caller.

## Steps (verify every write at the data layer: read the rows)

1. **Setup.**
   - Action: the manager pastes `1. OG: 101-104` on web → Housekeeping → Setup.
   - Expected: 4 `HotelRoom` rows, and readiness counts the hotel as ready.
2. **Occupancy via Orla.**
   - Action: the manager says "departures today 101 and 102, stayover 103" and confirms.
   - Expected: `RoomDay` rows exist; 101, 102 and 103 are UNCLEAN; the `RoomStatusEvent` source is ORLA; 104 has no row.
3. **Daily prompt.**
   - Action: on the manager's first open of the day, before step 2, Orla opens once with the hotel named.
   - Expected: a second open the same day does not re-open it.
4. **Summary.**
   - Action: open the calendar day summary.
   - Expected: checkout 2, stayover 1, total 3, people = staff on shift. Typed counts in `DailyShiftSummary` are unchanged.
5. **Cleaner start.**
   - Action: worker A taps 102 → Start. Worker B then taps 102 → Start.
   - Expected: B is refused, naming A. Typing 102 on an old binary is also refused, naming A.
   - A start on a future-dated shift is refused. So is a start before the shift has checked in, as
     finishing already is [WM-13, HK-1, 2026-12-20 traversal]. Read the start field back from
     Postgres: it stays null.
6. **Cleaner finish via Orla.**
   - Action: A says "done with 102".
   - Expected: Orla points to "finish room 102". A says that and confirms. Exactly one `RoomLog` for 102; the RoomDay is INSPECTION.
7. **Checker, send back at 100.**
   - Action: the checker ticks all items, adds a photo and a note, and taps Send back.
   - Expected: the verification is NEEDS_REWORK with score 100; the RoomDay is UNCLEAN, still held by A; a rework assignment exists for A.
8. **Rework.**
   - Action: A completes the rework task with evidence.
   - Expected: the RoomDay is back in INSPECTION.
9. **Checker, clean at a low score.**
   - Action: the checker ticks 2 of 8 items, adds a photo, and taps Mark clean.
   - Expected: PASSED, score 25, RoomDay CLEAN. A second submit for the same room is refused (409) and nothing is written.
10. **Orla, checker.**
    - Action: the checker asks "which rooms can I check?".
    - Expected: lists only INSPECTION rooms, with the cleaner's name. It never says there is no room
     list [CK-3, 2026-12-20 traversal].
11. **Cutover switch.**
    - Expected with the switch ON: a worker's Orla has no `rooms.my_rooms` / `rooms.fix_my_room` (`GET /chatbot/tools`), and the old "My rooms" chip is refused.
    - Switch it OFF (runbook), reload: both are back, and the new binaries show the typed screens.
    - Switch it ON again.

12. **Copy from the previous day [WM-2, 2026-12-20 traversal].**
    - Action: tomorrow, copy today's room assignments forward (the copy action on the board).
    - Expected: the copied rows are not CLEAN. Read the `RoomDay` rows back from Postgres and check
      their status.

## Knowingly untested here

- Arabic and Urdu layout; 375px.
- Store adoption: older binaries on the typed flow during the transition.

# Scenario 30: Room assignment, ideal cleaning time and earned time

Covers the owner's 2026-12-15 feature as one flow on real data:
- a manager gives rooms to a cleaner for a day ("assigned = reserved");
- the manager sets ideal minutes per room, with a hotel default;
- each finished room records actual minutes next to the ideal, frozen at Finish;
- earned time = ideal minutes of finished rooms, plus 30 min once over 4 h, shown beside clock time.

It covers all surfaces:
- web: manager board and setup, worker `/rooms`, checker `/inspections`, attendance;
- manager, worker and checker apps;
- Orla (`housekeeping.assign_rooms`, `housekeeping.set_room_minutes`, `board_summary`, `my_rooms_today`, `my_hours`).

**Status:** New scenario, added 2026-12-15. **Partly exercised on production 2026-12-20.** Steps outside that run stay open. Every rule has a real-Postgres test behind it:
- `housekeeping-assignment.db.test.ts`
- `chatbot-room-assignment-tools.db.test.ts`
- `earned-time.test.ts`
- `chatbot-duration.test.ts`

Those tests are not a substitute for this run.

## Preconditions

- A fictional test hotel with a room list (`1. OG: 101-110`), a manager, two workers (Ada, Ben) and a checker.
- Ada and Ben have a shift there today and are checked in.
- Migration `20261215120000_room_assignment_minutes` is applied.
- Apps are built after commit `589692dd`.

## Steps (verify every write at the data layer: read the rows)

1. **Default and minutes.**
   - Action: on web → Room board → Room setup, save default 30, then set floor "1. OG" to 30 and room 105 to 60.
   - Expected: `Hotel.default_room_minutes = 30`; `HotelRoom.ideal_minutes` is 30 on every room on the floor and 60 on 105.
2. **Assign on web.**
   - Action: on the board, Select rooms, pick 101–104, then Assign to Ada.
   - Expected: `RoomDay.assigned_to_id = Ada` and `assigned_by_id = manager` for those 4 rows; the load card reads "Ada · Rooms: 4 · 2h".
3. **Assign on the manager app.**
   - Action: open room 105 and tap Ben.
   - Expected: the row has `assigned_to_id = Ben`; the web board shows the same after a refresh.
4. **Reservation holds.**
   - Action: Ben opens 101 in the worker app.
   - Expected: no Start button; the screen says the room is given to Ada; the tile shows a lock with "For Ada…".
   - Action: Ben's direct `POST /housekeeping/rooms/<101>/start`.
   - Expected: 409 naming Ada.
5. **Ada cleans.**
   - Action: Ada starts and finishes 101–104, on web `/rooms` for two of them and the app for the other two.
   - Expected: each row gets `actual_minutes` and `ideal_minutes_snapshot = 30`.
   - A start on a shift that has not checked in yet is refused, as finishing already is
     [HK-1, 2026-12-20 traversal]. Read the room's start field back: it stays null.
6. **Edits do not move the past.**
   - Action: set 101 to 45 minutes.
   - Expected: 101's `ideal_minutes_snapshot` stays 30.
7. **Earned time.**
   - Action: open Ada's attendance record on web and her shift card in the app.
   - Expected: `earned_minutes = 120`, `rooms_finished = 4`, no break; clock time is shown too.
   - Action: the 9-room variant.
   - Expected: 270 + 30 = 300.
8. **Checker.**
   - Action: open web `/inspections` and the checker app board.
   - Expected: rooms waiting show cleaner and "N / 30 min".
9. **Release (no deadlock).**
   - Action: cancel Ben's shift.
   - Expected: 105 shows "not on shift"; Ada can now Start 105.
10. **Copy.**
    - Action: tomorrow, with Ada on shift, press "Same rooms as the day before".
    - Expected: only Ada's rooms are copied; Ben (no shift) is skipped with a reason. Copied rows are not
      CLEAN: read the `RoomDay` rows back and check their status [WM-2, 2026-12-20 traversal].
11. **Orla.**
    - Actions and expected results:
      - "gib Ada die Zimmer 106 bis 108" → confirmation lists 106, 107, 108 (3 rooms · 1h 30m) → rows written;
      - "each room takes half an hour" → `set_room_minutes` all_rooms 30;
      - "how much work has Ada got today?" → `board_summary` load line;
      - Ada asks "welche Zimmer habe ich heute?" → `my_rooms_today` lists her rooms first.

12. **Too-fast cleans are flagged, not refused [HK-2, D10/D23, 2026-12-20 traversal].**
    - Rule: a clean finished in under 25% of the room's ideal minutes is accepted and paid unchanged.
      It is flagged "too fast" on the manager and checker room boards and in reports. It is never
      shown to the worker.
    - Action: Ada finishes a room with `ideal_minutes_snapshot = 30` in under 7.5 minutes.
    - Expected: the finish is accepted. The row keeps its `actual_minutes`. `earned_minutes` still
      counts the full 30. The "too fast" flag shows on the manager and checker boards and in reports.
      The worker's screen shows no flag.

## Pass criteria

All rows read back as stated. No surface offers a button the server refuses. No raw translation key is visible on any screen: `locale-keys-used.test.ts` guards this in CI.

## Knowingly untested here

- Push notifications on assignment: there are none, by design.
- Payroll calculations: earned time is an export column only and does not change pay logic.

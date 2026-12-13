# 2026-12-13: Room board step 5 (checker) hardened, step 6 (cutover) code

## Owner decisions
- "yes" to Orla `housekeeping.rooms_to_check`: checker only, `APPROVED_2026_12_13_ROOM_BOARD_CHECKER`.
- "it's checker's dicision. at any score the room can be passed or refused. rework can be assigned for the it."
  - Board path: "complete" gives PASSED and the room becomes CLEAN at any score.
  - "rework" gives NEEDS_REWORK plus a rework round at any score, including 100.
  - The score computed from ticks is stored as is, so ratings, tiers and the leaderboard read it.

## Step 5: what shipped
- **Backend:** `POST /quality/inspections` takes `room_day_id`.
  - The server resolves the room, the cleaner and their shift.
  - Score = ticked ÷ shown; photos still required.
  - In the same transaction: the log is linked, and the room moves INSPECTION → CLEAN, or → UNCLEAN held for its cleaner. Rework completion returns it to INSPECTION.
  - The old path is unchanged for installed binaries.
- **Checker app:**
  - "Start checking" opens the board filtered to INSPECTION, oldest first, showing the cleaner and finish time.
  - Check screen: checkboxes, a live score, photos, one comment box (used as the rework notes), "Mark clean" and "Send back".
  - Fallbacks: the old picker when the switch is off or nothing is waiting; Retry on a first-load failure.
- **Worker app:** a room sent back to its cleaner shows "sent back by a checker" and a link to the rework task, never Start.

## Hardening: independent reviews
- **Security: PASS.**
  - The approval text was corrected: ADMIN also holds `quality:write`, and `audience` is what limits the tool to checkers.
- **Fixed, all with real-DB tests that fail on 135532a2:**
  - **M1:** a rework that expired or whose shift was cancelled left the room held all day. It is now released by compare-and-swap in the expiry job and in `assignments.update` cancellation.
  - **M2:** a re-clean by a different cleaner linked the first cleaner's log to someone else's check. A log is now only linked to its own worker's check; the room is found by hotel, day and room key.
  - **L1:** the commit-time compare-and-swap now also matches the cleaner and the log, not just the status.
  - **L2:** `quality.assign_rework` on a board room now holds it again (INSPECTION → UNCLEAN).
  - **L3:** the owner decision above.
  - **L4/SEC-01:** permission is checked before any message that names a room; an unknown id gets the same 403.
- **App review: no Critical or High findings. Fixed:**
  - a load failure read as "no longer waiting";
  - "Submitted" appeared over "no longer waiting";
  - a double tap uploaded twice;
  - the poll wiped a check in progress (the form now stays, with a banner).

## Step 6: cutover code
- **One switch:** `FEATURE_ROOM_BOARD` ON retires `rooms.my_rooms`, `rooms.fix_my_room` and `rooms.record_worker_count`. They are removed from every manifest and chip list (`offeredTo`), and the executor refuses them as well, because an older app's chip calls the executor directly. OFF brings them back.
- **Test:** `chatbot-room-board-cutover.test.ts`.
- **Runbook:** `docs/ops/ROOM_BOARD_CUTOVER.md`.
- **E2E:** scenario 29.
- **Production state at this commit:** `GET /features` gives `{"room_board":false}`, so nothing changes for users yet.

## Gates
See the commit. Backend, frontend, worker, checker and manager apps all pass, with 0 lint errors.

## Knowingly untested
- No device or simulator run of either app. Not checked: multipart upload against the live API, 375px, RTL, how screen readers read the checkboxes.
- Scenario 29 has not been run live; that needs the switch on and the new binaries.
- A count of hotels with room lists was not taken: production DB reads are not permitted for the agent. Use web → Housekeeping → Setup readiness.

## Rollback
- `FEATURE_ROOM_BOARD` off.
- Backend: `rollback.sh` (no migration).
- Code: revert the commits.

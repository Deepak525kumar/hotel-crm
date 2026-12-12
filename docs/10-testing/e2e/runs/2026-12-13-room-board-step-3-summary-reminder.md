# 2026-12-13: Room board step 3 (Orla manager tools), daily summary from the board, daily reminder, Orla on every screen

## Owner decisions this run
- "keep exact copy": copy-previous-day copies values as they are (plan "Decisions after approval").
- "approve all four": housekeeping.set_occupancy, copy_occupancy, set_room_status, board_summary (GD-19 §2b).
- Daily shift summary, owner's definitions:
  - checkout = departure + departure/arrival
  - stayover = stayover
  - total = checkout + stayover
  - people working = distinct staff on a CONFIRMED, IN_PROGRESS or COMPLETED shift that day
- Daily prompt: "open Orla once a day".
- Orla "on all screens".

## What shipped
- **Orla tools** (`housekeeping.tools.ts`, `room-spec.ts`): rooms are matched in code against the hotel's own list, and unknown rooms are refused before confirmation. Writes are recorded with source ORLA. Deployed a2876f58; health 200, chatbot 401 (on, booted with the tools approved).
- **Shift summary** (`calendar/shift-summary/service.ts`): counts are derived when read, so there is no job to fail.
  - Hotels without board data keep their typed room counts.
  - The stored row is never overwritten, so the typed numbers come back if the board is not used.
  - Orla's day-summary tools say where each number came from, and say when typed room counts are overridden by the board.
- **Daily reminder:** `GET /housekeeping/today-prompt` covers managers and RMs (admins get an empty list). Web (`useDailyRoomPrompt`) and the manager app (in ChatLauncher) open Orla once per Berlin day with a local message and buttons. A button press sends ordinary text through the approved tools.
- **Orla on every screen** in all three apps: one launcher in the root layout. It is hidden on sign-in, consent, onboarding, the wrong-app screen and the Orla screen, and lifted above the tab bar. It probes only after sign-in. The web already showed Orla on every page.
- **Fixed on the way** (manager app):
  - The summary editor fetched without start/end dates (400 every time).
  - It compared a full ISO timestamp with a day key.
  - Either fault alone made it open blank over the day's numbers.

## Evidence
- Real Postgres:
  - `chatbot-housekeeping-tools.db.test.ts` (7)
  - `shift-summary-derived.db.test.ts` (3)
  - `housekeeping-board.db.test.ts` (+2 for the reminder; RM included)
- Live routing (`chatbot-routing-check.ts`):
  - Runs 1–2: 124/126 and 123/126. "How many rooms are still unclean?" missed twice, and the description was reworded.
  - Run 3: all 12 new cases pass.
  - Final run with the reminder buttons: **130/130**.
- Gates:
  - Backend: 5095 tests.
  - Frontend: 294 tests and build OK.
  - Manager app 257, worker 424, checker 395.
  - Typecheck and lint: 0 errors.

## Knowingly untested here
- **The reminder opening in a real browser or phone for a signed-in manager.** No manager session was available to this run. The logic is unit-tested, and the endpoint is tested against real Postgres.
- **The app-wide launcher's position over each tab bar on real devices.** The 56pt tab-bar height is React Navigation's default and has not been measured on a device.
- **Mobile changes reach users only in the next binary** (no OTA yet).

## Rollback
- Backend: `rollback.sh` to the previous release. No migration in this change.
- Web: promote the previous Vercel deployment.
- The derived summary leaves the stored rows untouched, so rolling back restores the typed numbers exactly.

## Hardening pass (independent reviews, same day)
- Security review: PASS. No Critical, High or Medium findings. Two Low notes (hotel names reach the model as user text; `visibleHotelIds` does not filter on is_active) were accepted with no change: writes still need confirmation and authorization comes from req.auth.
- **F-1 (Medium), fixed:** saving the summary overwrote the typed counts with derived ones. Both clients fill the form from the derived view and post every field back, so a notes-only save copied board rooms and the shift headcount into the stored row. Once the board day was cleared, the copied numbers came back labelled "manual". `upsertSummary` now never updates the headcount, and leaves the room counts alone while the board has occupancy that day. The real-DB test was rewritten for this scenario; it fails on the old code (2 failing) and passes on the fix.
- **F-2 (Low), fixed:** the manager-app daily prompt could push Orla over onboarding, consent or the wrong-app screen. It now waits for a normal screen.
- Gates: backend 5095, manager-app 257; typecheck and lint 0 errors.

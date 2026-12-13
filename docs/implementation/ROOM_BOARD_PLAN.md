# Room-centric housekeeping flow for workers and checkers: research and plan

| Field | Value |
|---|---|
| Status | **APPROVED 2026-12-13** by the owner. Steps 0–1 done and hardened; step 2 code shipped (see Progress). |
| Where we are | See "Progress" at the end. Update it as each step lands. |
| Governs | Worker + checker room-board flow, rollback infrastructure, and the Orla tool changes listed below. |


## Context
The product owner wants a simpler, room-centric flow in our worker and checker apps, modelled on the commercial housekeeping app shown in the 2026-12-11 recording.

What that app has:
- A board of room tiles grouped by floor, coloured by cleaning status, showing occupancy icons and an assignee badge.
- A room detail screen with Start/Stop cleaning.
- A "My Tasks" list.
- Issues (photo + tags + assignee + comments); not wanted here (see below).
- Checkers who turn a room from "Inspection" to "Clean" or send it back.

The checker flow changes the most. Nothing else may break, and Orla must learn the new features and forget the ones being replaced. We build the ideas in our own design; we do not copy that app's look or wording.

**Owner decisions (2026-12-13):**
- **Room list:** the admin or manager sets up each hotel's floors and rooms once, with bulk paste/CSV. It can be seeded from room numbers already logged.
- **Score:** the checker ticks checklist boxes, and the 0–100 score = boxes ticked ÷ boxes shown. There is no manual score, and ratings, tiers and the leaderboard keep working.
- **No "deductible" concept:** defects are quality categories only, with nothing about pay.
- **Occupancy:** the manager saves it every day (departure / stayover / arrival / vacant / occupied). They can do it in the app or through Orla, so Orla needs clear, reliable tools for it.
- **Photos stay mandatory:** every inspection needs at least one photo, as today (the `recordInspection` guard is unchanged).
- **Cleaners pick their own rooms:** any cleaner on shift taps an unclean room and starts it, and starting it claims it. There is no manager room assignment.
- **No Issues feature.** The checklist defects on inspections are enough. This removes every Issue, comment, camera-to-issue and issue-tool item below.
- **Everyone switches at once:** one cutover date, with every hotel's room list entered beforehand. There is no per-hotel flag.


## Step 0: every change reversible (owner requirement 2026-12-13, done BEFORE any room-board work)
Findings in today's setup:
- `deploy.sh` deletes the previous build (`rm -rf backend/dist`, line 91) and runs `prisma migrate deploy` (line 77) with no backup.
- The 82 migrations are forward-only, with no down scripts.
- `.env` on EC2 is edited by hand with no copy.
- Mobile binaries cannot be rolled back at all (no OTA).
- Vercel (web) already supports instant rollback to any earlier deployment.

What to build:
1. **Release directories on EC2:**
   - deploy into `/home/ubuntu/releases/<sha>/dist` and switch a `current` symlink, keeping the last 5;
   - pm2 runs `current`;
   - a `rollback.sh [<sha>]` repoints the symlink to the previous (or a named) release and reloads pm2, and is runnable over SSM in about a minute;
   - `deploy.yml` and the manual S3/SSM path both use it.
2. **Database safety:**
   - before every `migrate deploy` that has pending migrations, take an RDS snapshot named after the sha and wait for it (`aws rds create-db-snapshot`);
   - add an IAM permission to the instance or the deploy role for that.
3. **Migrations expand-then-contract only:**
   - each schema change is additive in one release (new tables or columns, nullable or defaulted), so the previous build still runs against the new schema and code rollback never needs a schema rollback;
   - drops and renames happen in a later release, after the old code is gone;
   - every new migration ships with a hand-written `down.sql` beside it, documented and tested on local Postgres;
   - a CI/jest check fails a migration containing `DROP`/`RENAME`/`NOT NULL` without default unless it is in a "contract" release.
4. **`.env` changes:**
   - an `env-edit.sh` that copies `.env` to `.env.bak-<timestamp>` before any edit (keeping the last 10);
   - a matching restore command.
5. **Mobile and behaviour changes:**
   - a server-side kill switch per feature (env flag, e.g. `ROOM_BOARD`, plus `/api/v1/features`), read by the apps at launch;
   - new screens fall back to the old ones when it is off, so a bad mobile release is neutralised without a store update;
   - the old endpoints stay while any installed binary still uses them.
6. **Infra changes (AWS, GitHub):**
   - record the before-state in the run log (e.g. the security group backup JSON) and the exact command to undo;
   - stored in `docs/ops/ROLLBACK.md`, not the scratchpad.
7. **Runbook + drill:**
   - `docs/ops/ROLLBACK.md` covers code, database, env, web (Vercel "promote previous") and mobile (kill switch);
   - do one real rollback drill on production (deploy, roll back, roll forward) and record it in an E2E run log;
   - save a project memory and add the rule to CLAUDE.md: "every change must name its rollback."

The room-board cutover then becomes reversible: turning `ROOM_BOARD` off brings back the old typed flow in the new binaries, the additive schema stays harmlessly, and the backend rolls back by symlink.

## What exists today (research findings)
- **No room inventory.** `RoomLog` (schema.prisma:1475) is a per-day row a worker types: `room_number`, `room_key`, `@@unique([hotel_id, day, room_key])`, `verification_id?`.
  - Room "state" is derived, never stored: `AWAITING_CHECK | PASSED | NEEDS_REWORK | REWORK_SUBMITTED` (`rooms/service.ts:103`).
  - No floors, no cleaning status, no occupancy, no start/stop times.
- **ADR-028** ("rooms completed per worker, no room-task layer") is an earlier owner decision that the new board directly reverses. It needs a superseding ADR.
- **Quality:** `QualityVerification` (1199) holds `score` 0–100, `criteria_scores` Json, `photo_urls`, the rework fields, and `room_number` as free text.
  - The checklist is in `quality/inspection-checklist.ts`: dust, bathroom, bed_linen, mirror, floor, minibar_restocking, fragrance_amenities, other.
  - `recordInspection` (`quality/service.ts:1097`): at least 1 photo, `assertCanInspect` (checker on shift at the same hotel), `assertShiftHasStarted`, and `refreshWorkerOverallRating` in the same transaction.
  - Rework is a linked assignment (ADR-069), driven by three jobs: escalation, expiry and digest.
- **No Issues/maintenance entity and no pay calculation anywhere.**
- **Room data is consumed by:**
  - analytics (`rooms_completed` = RoomsCompletedEntry + RoomLog count);
  - reports `rooms` dataset (`reports/service.ts:213`);
  - Orla `reports.work_summary`, `rooms.team_today`, `analytics.my_stats`;
  - checker `/rooms/for-check`;
  - manager `/rooms/for-hotels`;
  - retention cascade.
- **Apps today:**
  - Worker: Home, Rooms (typed log), Schedule, Attendance, Profile; plus shift/[id] (check-in/out), rework/[id], check/[id], ratings.
  - Checker: Home ("Start checking" gated on check-in), inspection/select-room (list: awaiting / reworked / checked), rating/[id] (Pass/Fail per item + score override + photos), verification/[id], History.
- **Orla:** 57 tools. Those touching rooms/quality are listed in "Orla" below. The tests that pin tool names are chatbot-tool-design-rules (`OTHERS` list), chatbot-real-permissions (`CHECKER_ONLY_SELF_TOOLS`), chatbot-executor-authz (`SHIFT_ONLY`), and the registry-hygiene and approval-gate tests.

## Principle: the new flow writes into the existing records
Keep `RoomLog`, `QualityVerification`, rework and their consumers. The new flow writes into them, so analytics, reports, ratings, the leaderboard, the manager and web pages, the rework jobs and Orla's counts all keep one source and need no change.

**Cutover (everyone at once):**
1. Ship the backend and the manager/web setup first, then enter every hotel's room list. Room setup shows "N of M hotels ready".
2. On the cutover date, the new worker and checker binaries go live and the old typed flow is removed from the apps and from Orla.
3. The backend keeps the old endpoints (`POST /rooms/assignments/:id/rooms`, `GET /rooms/for-check`, rating without `room_day_id`) answering for **older installed binaries**, because there is no OTA. They are removed once store adoption of the new version is near complete.

## Database (Prisma migration, additive only)

| Model | Fields | Notes |
|---|---|---|
| `HotelFloor` | id, hotel_id, name ("2. OG", "Public spaces"), sort_order | `@@unique([hotel_id, name])` |
| `HotelRoom` | id, hotel_id, floor_id, number, room_key (same normalisation as RoomLog), kind ROOM \| PUBLIC_AREA, active, sort_order | `@@unique([hotel_id, room_key])`; soft-deactivate, never delete (history) |
| `RoomDay` | id, room_id, hotel_id, day @db.Date, occupancy (VACANT \| DEPARTURE \| STAYOVER \| ARRIVAL \| DEPARTURE_ARRIVAL \| OCCUPIED), cleaning_status (UNCLEAN \| IN_PROGRESS \| INSPECTION \| CLEAN \| DND \| OUT_OF_ORDER \| OUT_OF_SERVICE \| NO_SERVICE), assigned_worker_id?, cleaning_started_at?, cleaning_finished_at?, cleaned_by_id?, room_log_id? (unique), occupancy_set_by_id/at, status_changed_by_id/at, note | `@@unique([room_id, day])`. One row per room per Berlin day, created lazily when the board is opened or occupancy is saved |
| `RoomStatusEvent` | room_day_id, from, to, actor_id, at, source APP \| ORLA \| SYSTEM | Audit and "last housekeeping" history |

- `RoomDay.assigned_worker_id` is replaced by `cleaned_by_id`, which is set by **Start** (the cleaner claims the room). A second cleaner pressing Start on a room in progress is refused with the name of who has it, the same message the RoomLog duplicate gives today.
- Relations go on Hotel, User and RoomLog. Retention: everything cascades from `HotelRoom`, and the sweep job is extended (`retention/platform-table-sweep-job.ts`).
- The defects are the existing checklist keys (dust, bathroom, bed_linen, mirror, floor, minibar_restocking, fragrance_amenities, other). There are no new tag tables.

## Backend
**New module `backend/src/modules/housekeeping/`** (routes / controller / service / types, the same shape as the others).
- **Setup:**
  - Floor and room CRUD plus bulk import (paste/CSV).
  - "Seed from logged history": distinct `RoomLog.room_key` per hotel → a draft list the manager confirms.
  - Gate: `staffing:write`, plus hotel scope via `checkHotelAccess`.
- **Board:**
  - `GET /housekeeping/board?hotel_id&day` returns floors → rooms with that day's RoomDay, the assignee name, and floor counts (departures, stayovers, arrivals).
  - Who may read it:
    - managers, RMs and admins: their scope;
    - workers and checkers: only hotels where they hold an active assignment that day, using the same rule as `resolveVisibleHotelIds` (`rooms/service.ts:418`).
- **Occupancy:** `PUT /housekeeping/occupancy` takes a bulk list of `{room, occupancy}` for a day. Gate: `staffing:write`.
  - DEPARTURE / DEPARTURE_ARRIVAL / STAYOVER set `cleaning_status=UNCLEAN`, unless the room is already being cleaned or is done.
  - VACANT leaves the status alone.
- **Worker cleaning:** `POST /housekeeping/rooms/:roomDayId/start` (claims the room: it must be UNCLEAN and not already claimed) and `/finish`. Cancelling a start releases the claim.
  - Gate: worker or checker role, on their own active, checked-in shift (re-use `rooms/service.ts` logRoom guards 162–231).
  - **Finish creates the `RoomLog` through `roomService.logRoom`** (so counts, reports and the checker queue keep working), links `room_log_id`, and sets `INSPECTION`.
  - Hotels with no checkers: a hotel setting `auto_clean_without_inspection` sets `CLEAN` directly.
- **Status change:** `PATCH /housekeeping/rooms/:roomDayId/status`.
  - Manager: any status.
  - Checker: CLEAN only through an inspection.
  - Worker: DND only.
  - Every change writes a `RoomStatusEvent`.

**Quality changes (the checker flow).**
- `recordInspection` gains an optional `room_day_id`:
  - It resolves the RoomDay's `room_log_id` and assignment, so the checker never picks a worker; the board already knows who cleaned the room.
  - It sets `cleaning_status` to CLEAN on complete, or UNCLEAN on rework, inside the same transaction.
- **Score rule** (`quality/inspection-checklist.ts`): the checker ticks the items that are OK. score = round(100 × ticked ÷ items shown). Each unticked item is recorded in `criteria_scores` as 0 and becomes a defect tag on the check.
  - The manual override is removed. The ≥70 PASSED rule and the tiers stay as they are.
- Rework stays a linked assignment (ADR-069), so the escalation, expiry and digest jobs are untouched.
  - "Send back" = outcome rework. The room goes back to UNCLEAN and to its cleaner.
  - When rework is completed, the room returns to INSPECTION.
- The rule of at least one photo stays for **every** check, as today (owner decision); `recordInspection`'s guard is unchanged.

**Permissions** (checked against the real `ROLE_PERMISSIONS`): **no new tokens** (decided while building, 2026-12-13). Reads use `rooms:read` (all 5 roles, scoped in the service); manager writes use a role gate plus `rooms:write`; Start/Finish are **worker-only**, as only workers log rooms today. Every manager gate lists `manager` **and** `regional_manager`.

**Superseding ADR:** [ADR-076 Room board and daily room state](../14-governance/architecture-decisions/ADR-076-room-board-and-daily-room-state.md) (ACCEPTED 2026-12-13), replacing ADR-028's "no room-task layer". Update the quality MODULE_SPEC, register a new housekeeping module spec, and update the Specification Issues Register.

## UI, tied to the data and backend above

**Worker app** (`mobile/worker-app`):
- **Rooms tab** becomes the board when the hotel has it enabled.
  - It shows today's hotel from the checked-in assignment, with "My rooms" first, then floors as tiles (status colour + occupancy icon).
  - It is fed by `GET /board`. The old typed list (`(app)/rooms.tsx`) is removed at cutover, but returns if the `ROOM_BOARD` kill switch is turned off (see step 0).
- **Board order:** rooms I am cleaning first, then unclean rooms that need cleaning (departures before stayovers), then the rest.
- **Room detail** shows occupancy, the task implied by occupancy (full clean for a departure, light clean for a stayover), Start/Stop (`/start`, `/finish`), the last housekeeping, and "Do not disturb".
- **Home** keeps check-in and stats. Tasks are "my rooms today" plus rework rounds, which already exist.
- **Removed later:** typing room numbers (kept as a fallback until every hotel has a room list).

**Checker app** (`mobile/checker-app`, biggest change):
- **Home** keeps the shift check-in gate (`lib/checking-eligibility.ts`).
- **"Start checking"** opens the **board filtered to INSPECTION**, grouped by floor, each tile showing who cleaned the room and when. Fed by `GET /board?status=INSPECTION`; this replaces `inspection/select-room.tsx` and `select-worker.tsx`.
- **Room check screen** replaces `rating/[id].tsx`:
  - checklist **checkboxes** (ticked = OK), with a live score;
  - photos (at least one, for either button, as today);
  - comment;
  - two buttons, **Mark clean** and **Send back**.
  - It posts to `/quality/inspections` with `room_day_id`.
- **Kept:** History, Leaderboard, verification/[id] (evidence), shift and attendance screens.

**Manager app and web** (they must exist for the flow to work, because managers own setup and occupancy):
- Room setup (floors, rooms, bulk paste, seed from history).
- Daily board with **bulk occupancy** per floor, and who is cleaning or has cleaned each room (read-only).
- Web: `frontend/app/(protected)/housekeeping/*`. Manager app: entries in More.
- Existing analytics, leaderboard and reports pages are unchanged; they read the same RoomLog and QualityVerification.

**Locales:** every new string goes into frontend, worker, checker and shared, in 6 languages each (`locales.test.ts`).

## Orla
**New tools** (each with its own `APPROVED_2026_12_xx` constant, a "Use when…" description, real permissions, no ids from the model, and names resolved with the existing resolvers):
- **Manager:**
  - `housekeeping.set_occupancy`: HIGH, confirm. Args: hotel_name, day, and a list of rooms or ranges + occupancy, e.g. "departures today 101–110, 214; stayovers 2. OG". Uses a `prepare` hook (`tools/registry.ts`) to expand ranges and floors into exact rooms, and shows them before Yes.
  - `housekeeping.copy_occupancy`: e.g. "same as yesterday except 305 vacant".
  - `housekeeping.board_summary`: READ. "How many rooms still unclean at East?", "who cleaned 214?"
  - `housekeeping.set_room_status`: HIGH. Out of order / out of service / DND for named rooms.
- **Worker:** `housekeeping.my_rooms_today` (READ), `housekeeping.start_room` / `finish_room` (LOW).
- **Checker:** `housekeeping.rooms_to_check` (READ).

**Changed:**
- `rooms.log_cleaned` → when the hotel has the board, routes to finish_room semantics (same RoomLog).
- `quality.assign_rework` keeps working (same rework).
- `analytics.my_stats` is unchanged.
- `calendar.day_summary` / `set_day_summary` keep their counts but say they are separate from per-room occupancy.

**Retired at cutover**, removed from the registry, the L0 commands (`router-l0.ts` my_rooms), templates, the routing cases and the pinned test lists:
- `rooms.fix_my_room` (no typed numbers any more);
- `rooms.record_worker_count` (counts come from the board);
- `rooms.my_rooms` → replaced by `housekeeping.my_rooms_today`.

The old and new tools are never registered together, so Orla never has two ways to do one thing.

**Tests and evals:**
- Update `OTHERS`, `SHIFT_ONLY` and `CHECKER_ONLY_SELF_TOOLS` lists.
- Add routing cases (en + de) for occupancy, assignment and "rooms to check".
- Run `chatbot-routing-check.ts` before and after.

## Delivery order
0. **Step 0 above (rollback),** finished and drilled first.
1. **ADR + specs.** Then schema (HotelFloor, HotelRoom, RoomDay, RoomStatusEvent) and the housekeeping module: setup, board, occupancy, start/finish, status, with tests.
2. **Manager web + manager app:** room setup (bulk paste, seed from history) and the daily board with bulk occupancy. Then enter the room lists for every hotel.
3. **Orla manager tools:** set_occupancy, copy_occupancy, board_summary.
4. **Worker app:** board, start/finish (→ RoomLog), room detail. Orla worker tools.
5. **Checker app:** board filtered to INSPECTION, checkbox check screen, `room_day_id` inspection, score rule. Orla `rooms_to_check`.
6. **Cutover:** release the new binaries, retire the typed logging UI, select-room/select-worker and the old Orla tools and L0 commands; update the docs and the E2E suite. The old endpoints stay for old binaries, then are removed.

## Effects and risks to watch
- **Counts must not double:** finish writes exactly one RoomLog (the unique index already prevents duplicates), and manual RoomsCompletedEntry stays separate as today.
- **Ratings:** removing the score override changes future scores only; past checks stay.
- **Photo rule:** unchanged (at least one photo on every check), so scenario 12 still holds.
- **Inspection gate:** `assertCanInspect` and `assertShiftHasStarted` stay. The board only lists rooms whose cleaner's shift has started.
- **Retention:** new tables must cascade, and the sweep test is extended.
- **Mobile releases:** every app change needs a new binary (no OTA yet). Keep the old screens working for older binaries until adoption.
- **Public repo:** fixtures use fictional names only, never the staff seen in the recording.

## Verification
- **Gates:** all five package gates, `locales.test.ts`, and `route-targets-exist.test.ts` for new routes.
- **Backend integration tests against real Postgres:**
  - occupancy → UNCLEAN;
  - assign;
  - start/finish writes one RoomLog;
  - inspection with `room_day_id` → CLEAN / UNCLEAN plus the score rule;
  - rework returns the room to INSPECTION;
  - claim rules (a second Start is refused; cancelling releases the claim);
  - scope (a manager cannot see another hotel's board; a checker only sees hotels they work at).
- **Data-layer E2E (new scenario file):** set up a fictional hotel → manager saves occupancy (app and Orla) → worker starts and finishes 2 rooms → checker marks one clean and sends one back → worker reworks → checker clean. Read the RoomDay, RoomLog, QualityVerification and analytics rows at each step.
- **Regression:** scenarios 12, 18 and 27, the analytics and leaderboard numbers unchanged for a hotel without the board, and the Orla routing check with no new repeat failures.

## Decisions after approval
- **2026-12-13, owner: "keep exact copy".** Copying the previous day's occupancy (web, app and Orla's `housekeeping.copy_occupancy`) copies each value as it is. It does not map yesterday's arrival to today's stayover or departure to vacant.

## Progress
| Step | State | Date | Evidence |
|---|---|---|---|
| Plan approved | done | 2026-12-13 | this file |
| 0. Rollback (releases, rollback.sh, RDS snapshot, env backups, migration guard, runbook, drill) | done (kill switch moves to step 1) | 2026-12-13 | docs/ops/ROLLBACK.md drill record; run log 2026-12-13-rollback-drill |
| 1. ADR + schema + housekeeping module | backend done; module spec still owed | 2026-12-13 | ADR-076; migration 20261212205238_room_board; run log 2026-12-13-room-board-backend |
| Hardening of steps 0–1 (owner: harden each step before the next) | done | 2026-12-13 | run log 2026-12-13-hardening-steps-0-1; ADR-076 addendum |
| 2. Manager web + app setup/board | code done, web live, hardened; owed: 375px/signed-in walkthrough, room lists for every hotel | 2026-12-13 | commits c998d58a, 6e8a357a; run logs 2026-12-13-room-board-manager-surfaces, 2026-12-13-hardening-step-2 |
| 3. Orla manager tools | done and live (owner approved all four); also: daily shift summary derived from the board, daily Orla reminder, Orla on every app screen | 2026-12-13 | run log 2026-12-13-room-board-step-3-summary-reminder |
| 4. Worker app | built and hardened: board, room detail, Orla cleaner tools (owner approved) | 2026-12-13 | run log 2026-12-13-room-board-step-4-worker |
| 5. Checker app | built and hardened: board inspections, checkbox score, rework round trip, Orla rooms_to_check (owner approved) | 2026-12-13 | run log 2026-12-13-room-board-step-5-6 |
| 6. Cutover | code done: one switch (FEATURE_ROOM_BOARD) retires the typed Orla tools; runbook docs/ops/ROOM_BOARD_CUTOVER.md; waiting on room lists for every hotel and store releases | 2026-12-13 | scenario 29 |

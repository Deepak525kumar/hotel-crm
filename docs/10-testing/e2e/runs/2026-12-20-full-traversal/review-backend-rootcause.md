# Backend and web root-cause review, 2026-12-20 full traversal

Read-only analysis. No source, test or config was edited, and no write was performed against any environment. Line numbers are from the working tree on `main` as read on 2026-12-20. "Verified" means read in code in this pass. "Not reproduced" means the live symptom was not re-run here.

Conventions used below:
- **Kind**: `bug` = plain defect, fix needs no owner decision. `policy` = the fix depends on an owner decision first. `bug+policy` = part is a plain defect, the rest needs a decision.
- **Migration**: every migration must be expand-only with a `down.sql`. "none" means the fix touches no schema.
- **Rollback**: code changes roll back by reverting the commit and running the backend release rollback (`rollback.sh`, see `docs/ops/ROLLBACK.md`). Config changes roll back through `env-edit.sh`. Named per item.
- **Test**: real-DB `*.db.test.ts` unless noted. "Fails today" means the assertion fails on the current code.

---

## Summary table

| ID | Root cause (one line) | Kind | Migration | Effort |
|---|---|---|---|---|
| SEC-2 / SR-2 | `updateEmployee` returns the raw record, not `toGeneralProfile` | bug | none | S |
| SEC-3 / SR-3 | blocklist GET has no role gate; workers and checkers hold `employees:read` | bug (worker) + policy (checker) | none | S |
| SR-16 | leaderboard `hotel_id` branch never checks the actor's group | bug | none | S |
| API-1 / SR-8 | checker bypasses hotel scope on `/crm/hotels`, DTO includes address and manager id | policy (+ S DTO fix) | none | S or M |
| SR-9 / WM-10 / MA-20 | hotel-group rows spread raw, `billing_info` not stripped for non-admin | bug (default-deny) + policy (who sees billing) | none | S |
| WM-11 / SR-10 | scope is group-grain by design; hotel managers reach sibling-hotel staff for reads and writes | policy | none (unless a stored roster is added) | M/L |
| SEC-1 / SR-1 | email route admits RM, and the email path lacks the manager-target rule that `updateUser` has | bug (alignment) + policy (whether RM may change manager email) | none | S (option b) |
| WM-1 / MA-ORLA-1 | L0 "who is working today" sends empty args, so no date filter and no cancelled filter; sorted by booking time | bug | none | S/M |
| MA-ORLA-1 (German) | tool summaries are English literals; language never reaches `compress()` | bug (this tool) + systemic | none | M |
| MA-9 | three queries with three definitions of "open" | policy (definition), then bug | none | M |
| HK-1 | `startRoom` has no "shift has not started" guard that `logRoom` applies | bug | none | S |
| HK-2 | earned minutes are the room's ideal, actual is recorded but never compared | policy | none (flag option needs a column) | S/M |
| MA-BC-1 | eligibility is computed and discarded on create; no count in the response or UI | bug (signal) + policy (refusal) | none | S |
| APPLE-R1 | EMAIL outbox sends to any address, no domain suppression | bug + config (owner confirms the domain) | none | S |
| SR-17 | teardown nulls real rows pointing at seeded data; the existing test asserts that behaviour | policy (conflicts with the test's stated design) | none | S |
| TEST-1 | suite reads `backend/.env`; a failing `rejects` prints the resolved env, secrets included | bug (test only) | none | S |

Cross-cutting: `middleware/permissions.ts:183` (`checkHotelAccess` bypasses `checker`) is the shared root of SR-3, SR-8 and SR-16. Fix each route, not the middleware, unless the owner decides checkers are fully cross-hotel.

---

## SEC-2 (= SR-2): PATCH /employees/:id returns special-category fields

- **Root cause**: `backend/src/modules/employee-management/service.ts:310` `return updated;` inside `updateEmployee` (starts at `:271`). `updated` is the raw `EmploymentRecord`, including `konfession` and `disability_status`. Every other return in the file uses `toGeneralProfile(...)` (definition `service.ts:61-69`, which strips both). The route `routes.ts:39-45` admits `admin`, `manager`, `regional_manager`. Verified: no client reads `konfession` (grep of `frontend/src`, `mobile/manager-app/src`, `mobile/shared/src`).
- **Fix approach**: `return toGeneralProfile(updated);` (one line). The return type changes to the `Omit<...>` shape, which the controller (`controller.ts:24-42`) passes through untouched.
- **Owner decision**: none for the two special-category fields. `personal_data` is classified Tier 2 general (`constants.ts:55`), not special-category, and `GET .../profile` already returns it to managers. Stripping it would be a separate policy choice, not part of this fix.
- **Kind**: bug.
- **Migration**: none.
- **Rollback**: revert the commit; backend release rollback.
- **Regression test**: new `backend/src/__tests__/employee-update-general-profile.db.test.ts`. Seed an `EmploymentRecord` with `konfession` and `disability_status` set to fictional values. Call `updateEmployee(managerActor, id, { job_title: 'Tester' })` with a manager whose scope covers the group. Assert `Object.keys(result)` contains neither `konfession` nor `disability_status`, and that the DB row still holds both (write path intact). Refusal case: a worker actor is refused with `ForbiddenError` and the row is unchanged. Fails today: the first assertion, because both keys are present.
- **Effort**: S.

---

## SEC-3 (= SR-3): checker and worker can read the hotel blocklist

- **Root cause**: `backend/src/modules/employee-management/routes.ts:161-166` `GET /hotels/:hotel_id/blocklist` has `checkHotelAccess()` and `requirePermission('employees:read')` only, and no `requireRole`. The sibling POST (`routes.ts:168-178`) and DELETE (`:186-191`) do have `requireRole(['admin','manager','regional_manager'])`. `employees:read` is held by WORKER (`config/constants.ts:458`) and CHECKER (`:368`), verified in the `ROLE_PERMISSIONS` array. `checkHotelAccess` returns allowed for checker unconditionally (`middleware/permissions.ts:183`), and admits a worker through the roster. The service `getBlocklist` (`service.ts:400`) does no scope check, by design per the route comment.
- **Fix approach**: add `requireRole(['admin', 'manager', 'regional_manager'])` before `requirePermission` on the GET, matching the POST. This closes the worker case.
- **Kind**: bug for the worker. The checker case is a policy question (owner decision 2 in the security review: count only, or no access at all).
- **Migration**: none.
- **Rollback**: revert; backend release rollback.
- **Regression test**: new `backend/src/__tests__/employee-blocklist-read.db.test.ts`, driven through the router with supertest so the route gate is exercised. (1) A roster-eligible worker `GET` gets 403, and the body contains no entry. (2) A checker `GET` for a hotel in another group gets 403 (once the owner chooses "no access"). (3) Positive control: a manager in scope gets 200 and `total` equals the seeded count. Fails today: case 1, because the worker gets 200.
- **Effort**: S.

---

## SR-16: Süd checker reads Nord leaderboard by hotel

- **Root cause**: `backend/src/modules/quality/service.ts:2246` `if (hotelId) {` resolves the hotel's `hotel_group_id` and builds `where` from it. It never reads the actor. The actor-aware branches (`else if (actor && isScopedManagerRole ...)` and `else if (actor && (worker || checker))`, around `:2262` and `:2284`) only run when `hotelId` is empty. The route `routes.ts:166-167` admits any checker through `checkHotelAccess` (see `middleware/permissions.ts:183`). The analytics variant returns 403 because it is a separate route. Confirmed live in the review.
- **Fix approach**: in the `hotelId` branch, when `actor.role` is `worker` or `checker`, read the caller's own `EmploymentRecord` (same query as `service.ts` ~`:2286`). If the record is missing, not `ACTIVE`, or its `hotel_group_id` differs from `hotel.hotel_group_id`, throw `ForbiddenError`. A 403 matches the analytics variant better than an empty board.
- **Caveat to check before coding**: a checker with no `EmploymentRecord` would lose access entirely. Confirm whether checkers always have a record in their group. If not, the group must come from another source.
- **Kind**: bug (the service's own comment says checkers see only their own group).
- **Migration**: none.
- **Rollback**: revert; backend release rollback.
- **Regression test**: new `backend/src/__tests__/quality-leaderboard-by-hotel-scope.db.test.ts`. Two groups, Süd and Nord, each with one hotel, a checker with an `ACTIVE` record in Süd, and ratings in both groups. Assert `getLeaderboard(nordHotelId, 1, 25, checkerActor)` rejects with `ForbiddenError`. Positive control: `getLeaderboard(sudHotelId, ...)` returns only Süd worker ids. Fails today: the Nord call resolves with Nord rows.
- **Effort**: S.

---

## API-1 (= SR-8): checker sees 13 hotels across 6 groups

- **Root cause**: `backend/src/modules/crm/service.ts:25-134` `listHotels`. The comment at `:73-84` says checker is deliberately not scoped ("checker sees every hotel on both routes, by design"). The select at `:98-106` returns `address`, `manager_user_id` and `timezone`. Route `crm/routes.ts:41` admits checker.
- **Fix approach**: two options. (a) Narrow DTO for `worker` and `checker`: drop `address` and `manager_user_id`, keep `id, name, city, country, is_active, hotel_group_id`. Small. (b) Scope checker to its own group, which needs a checker group source (see SR-16 caveat). Medium.
- **Owner decision**: yes (security review decision 3: full directory with addresses, narrow DTO, or own group only). The "13 hotels" count is the documented design, so this is policy first.
- **Kind**: policy.
- **Migration**: none.
- **Rollback**: revert; backend release rollback.
- **Regression test**: new `backend/src/__tests__/crm-hotels-checker-scope.db.test.ts`. For (a): a checker `GET /crm/hotels` returns rows with no `address` and no `manager_user_id` keys. For (b): the checker's rows contain only hotels of the checker's group. Positive control: a worker still sees only roster hotels. Fails today: the address key is present.
- **Effort**: S for (a), M for (b).

---

## SR-9 (= WM-10, MA-20): manager sees hotel-group billing_info

- **Root cause**: `backend/src/modules/crm/service.ts:611` `rows.map(({ regional_manager, ...g }) => ({ ...g, ... }))` spreads the whole row, including `billing_info`. `getHotelGroup` returns the full row at `:655`. Routes `crm/routes.ts:69-74` and `:76-81` admit `manager` and `regional_manager`. There is no field-level projection anywhere. Verified: the admin edit form (`mobile/manager-app/src/app/admin/hotel-groups/new.tsx:61`) reads `billing_info` only in an admin screen.
- **Fix approach**: default-deny projection. In `listHotelGroups` and `getHotelGroup`, omit `billing_info` unless `actorRole === 'admin'`. Small.
- **Owner decision**: who sees billing (security review decision 4). Admin-only is the default-deny choice. If the RM needs it, extend the allow-list.
- **Kind**: bug+policy. The default-deny stripping is a plain fix; widening it is policy.
- **Migration**: none.
- **Rollback**: revert; backend release rollback.
- **Regression test**: new `backend/src/__tests__/crm-hotel-group-billing.db.test.ts`. Seed a group with a fictional `billing_info`. A hotel-scoped manager `GET /crm/hotel-groups` returns items with no `billing_info` key; `GET /crm/hotel-groups/:id` likewise. Positive control: admin still gets `billing_info`. Fails today: the manager response contains it.
- **Effort**: S.

---

## WM-11 (= SR-10): manager sees and acts on sibling-hotel staff

- **Root cause (verified, read-only)**: the scope model is group-grain by design. `backend/src/lib/scope.ts:122-139` `isWorkerInGroupScope` compares `EmploymentRecord.hotel_group_id`, and for a `hotel` scope it resolves the hotel's group and compares that. A hotel-scoped manager therefore passes for every worker in the group. Write paths that use it: `users/service.ts:605` (`updateUser`, which includes deactivate), `:717` (email), `:936` (profile), `:1080` (role). Read path: `users/service.ts:264`. The `EmploymentRecord.primary_hotel_id` field, which could carry hotel grain, is documented in the schema as display-only, so it cannot be used for a hotel check.
- **Fix approach**: depends on the decision. (a) Keep as-is, and record it. (b) Reads only: add a hotel-grain check to the write callers. (c) Neither: add a hotel-grain check to reads and writes. Any hotel-grain check needs a definition of "worker belongs to hotel X". The realistic signal is `WorkerAssignment` (or placements) at hotel X inside a window. That is a new query and a new definition, so it is M/L.
- **Owner decision**: yes (security review decision 5). I did not perform any write to verify this.
- **Kind**: policy.
- **Migration**: none if the existing `WorkerAssignment` table is used. A stored per-hotel roster would need an expand-only migration with `down.sql`.
- **Rollback**: revert; backend release rollback.
- **Regression test** (after the decision, for (b) or (c)): new `backend/src/__tests__/users-scope-hotel-grain.db.test.ts`. A manager scoped to hotel A calls `updateUser(workerPlacedOnlyAtSiblingB, { is_active: false })`. Assert it rejects with `ForbiddenError`, and that `is_active` stays `true`. Positive control: a worker placed at hotel A can be deactivated. Fails today: the deactivation succeeds.
- **Effort**: M to L depending on option.

---

## SEC-1 (= SR-1): RM can change a manager's sign-in email

- **Root cause**: `backend/src/modules/users/service.ts:674` `updateUserEmail`. The only role check is `actorRole !== 'admin' && user.role === 'ADMIN'` (`:704-706`). For a manager target, the scope check is `isWorkerInGroupScope` (`:716-720`), which passes for any user in the group, including MANAGER records. The product rule documented on `updateUser` (`:585-606`, 2026-08-06) says a non-admin may edit only WORKER and CHECKER targets, never MANAGER or RM. `updateUserEmail` does not implement that rule. The route `users/routes.ts:108` admits `admin` and `regional_manager`. Verified: `updateUser` already rejects manager targets for non-admin at `:603`.
- **Fix approach**: options. (a) Keep RM access and notify the old address. The notification path exists (`resolveEmailChangeSupervisors` and `emailTo` pinning). (b) Admin-only for MANAGER and RM targets, mirroring `updateUser:603`. Small. (c) RM change requires admin confirmation. New flow, Large.
- **Owner decision**: whether RM may change a manager's email at all. The alignment with the 2026-08-06 rule is a plain defect; relaxing or keeping it is policy.
- **Kind**: bug+policy.
- **Migration**: none for (a) or (b).
- **Rollback**: revert; backend release rollback.
- **Regression test**: new `backend/src/__tests__/users-email-change.db.test.ts`. An RM with group scope calls `PUT /users/:id/email` for a MANAGER in the same group. Assert 403, the `email` column is unchanged, and no change-notification outbox row was written. Positive control: RM changes a WORKER's email in the group, and the row updates. Fails today: the first request succeeds.
- **Effort**: S for (b).

---

## WM-1 (= MA-ORLA-1, English): Orla "who is working today?" lists 20–29 Dec, newest first

- **Root cause (verified)**: the L0 command `team_today` is at `backend/src/modules/chatbot/orchestrator/router-l0.ts:56-69`, with a static `args: {}` at `:58`. The comment at `:46-54` says these commands "answer today", but static args cannot compute today. The tool `assignments.list_for_my_team` (`tools/definitions/self-service.tools.ts:1114-1160`) passes `from`/`to` only when both are present (`:1140`), so with no dates there is no day filter. `status` is not set, so CANCELLED and REASSIGNED rows are returned. The service orders by `confirmed_at` descending (`backend/src/modules/assignments/service.ts:483`), which is the booking time, not the shift day. That gives the "newest booked first" list. The "+8 more" matches a 20-row default limit, with 12 rows shown in the summary (`self-service.tools.ts:1099-1108`). Orla answers this on L0 without a model call, so the L1 tool-selection path is not involved.
- **Fix approach**:
  1. Resolve the L0 args per request to the Berlin day: `from = to = todayIso()` (`tools/definitions/daily-operations.tools.ts:91`). That needs `L0Command.args` to accept a resolver. Small type change in `router-l0.ts:33`, read at `orchestrator.ts:597`. The duplicate-call check skips READ_ONLY tools, so a resolver is safe.
  2. Exclude CANCELLED and REASSIGNED by default when `status` is absent (in the tool or the list query). Additive.
  3. Sort by `day` ascending for a day view.
- **Kind**: bug. Not a product decision.
- **Migration**: none.
- **Rollback**: revert; backend release rollback.
- **Regression test**: new `backend/src/__tests__/chatbot-team-today.db.test.ts`, following `chatbot-housekeeping-tools.db.test.ts`. Seed a hotel and a manager. Shifts: one CONFIRMED today, one CANCELLED today, one CONFIRMED seven days out, booked most recently. Run the L0 match for "who is working today" through the orchestrator path. Assert the reply names only today's active worker, with no later date and no CANCELLED row. Refusal case: a worker invoking the same tool is refused, since the tool requires `staffing:read`. Fails today: the reply lists the +7-day shift.
- **Effort**: S/M.

---

## MA-ORLA-1 (German question, English answer)

- **Root cause (verified)**: `backend/src/modules/chatbot/tools/definitions/self-service.tools.ts:1082-1111` `compressTeamAssignments` builds English literals ("No shifts found for your team.", " on ", "unnamed", "day unknown", "(+N more)"). `orchestrator/templates.ts:15-17` `renderToolResult` returns `result.summary` as is. The orchestrator computes `language` (`orchestrator.ts:173`, `:740-742`) and applies it only to plain dates (`withPlainDates`, `:176`, `:181`). `compress()` never receives it.
- **Fix approach**: pass `language` into `compress` (executor, then compress), and localise the summary strings for `de` and `en` at least. The Orla strings are server-side, so the four-catalogue lockstep test does not cover them. Add a server-side test per language. The same pattern applies to other tools' `compress()`, which is a systemic follow-up.
- **Kind**: bug for this tool. The systemic fix across all tools is larger.
- **Migration**: none.
- **Rollback**: revert; backend release rollback.
- **Regression test**: in the same `chatbot-team-today.db.test.ts`, the German phrase "wer arbeitet heute" with a non-empty team asserts the reply contains German wording and does not contain "on " as the connector. Empty-team case asserts a German "keine" phrase. Fails today: the reply is English.
- **Effort**: M.

---

## MA-9: "Open requests" reads Home 0, Analytics 6, list 2

Three queries, three definitions.

1. **Analytics (6)**: `backend/src/modules/analytics/service.ts:432-440` counts `jobRequest` rows where `hotel_id` matches and `status` is in `OPEN`/`PARTIALLY_FILLED`. There is no date filter and no broadcast filter, so past-dated open rows and non-broadcast requests are counted. Also, `getHotelSummary` (`~:400-404`) uses `setHours(0,0,0,0)` on server-local time, not `CALENDAR_TIMEZONE`.
2. **Home (0)**: `mobile/manager-app/src/app/(app)/index.tsx:168-174` requests `status` OPEN/PARTIALLY_FILLED with `is_broadcast: true`, `per_page` 100. Then `mobile/manager-app/src/lib/dashboard.ts:240-252` `upcomingOpenJobRequests` drops rows before the device's today. The seeded open requests are non-broadcast (the review's Q-1), so the broadcast filter removes them. This is consistent with 0. Not reproduced live.
3. **List (2)**: `mobile/manager-app/src/app/requests.tsx:56-62` defaults `status` to null (all statuses) and `kind` to `all`. A count of 2 must come from a status or hotel chip set in the audit, which I did not reproduce.

- **Fix approach**: first decide one definition. Proposed: "open" = status OPEN or PARTIALLY_FILLED and `shift_date >= today (Berlin)`, optionally split by broadcast or standard. Then expose one server count (group and hotel summary) and make Home, Analytics and the list label use it. Replace the server-local date with `CALENDAR_TIMEZONE`.
- **Kind**: policy (the definition of "open") followed by bug (wire the counts together).
- **Migration**: none.
- **Rollback**: revert; backend and mobile release rollback. The mobile change needs an OTA or a new build, so check the rollback path for that.
- **Regression test**: new `backend/src/__tests__/analytics-open-requests-definition.db.test.ts`. Seed: one OPEN past-dated, one OPEN future non-broadcast, one OPEN future broadcast. Assert `getHotelSummary(hotel).open_requests.count` equals the agreed definition's count. Fails today: it reports 3 for the all-dates definition.
- **Effort**: M.

---

## HK-1: start room does not apply the "shift has started" check that logging applies

- **Root cause (verified)**: `backend/src/modules/housekeeping/service.ts:745-750` `startRoom` takes the first row from `onSiteShifts` (`:156-172`). That query selects only `id`, `hotel_id` and `day`, and filters `started_at: { not: null }`. It never checks that `started_at <= now`. The guard the finding mentions is `backend/src/modules/rooms/service.ts:229-232` ("Your shift has not started yet"), which runs in `logRoom`. `finishRoom` reaches `logRoom` only when no room log exists yet (`housekeeping/service.ts:~880-893`). So a future-dated check-in lets start succeed, and then finish fails: a stranded claim.
- **Fix approach**: add `started_at` to the `onSiteShifts` select. In `startRoom`, before the claim transaction (`:778`), refuse with the same message if `shift.started_at > new Date()`. Reachable only with a future-dated `started_at`, which is rare, so this is a small fix.
- **Kind**: bug.
- **Migration**: none.
- **Rollback**: revert; backend release rollback.
- **Regression test**: new `backend/src/__tests__/housekeeping-start-room-window.db.test.ts`. A worker has an `IN_PROGRESS` assignment today with `started_at = now + 30 min`, and an UNCLEAN room. Call `startRoom(workerActor, roomId)`. Assert `ValidationError` matching "has not started", and that the `roomDay` row stays UNCLEAN with `cleaned_by_id` null. Positive control: `started_at = now - 5 min` succeeds. Fails today: the start succeeds.
- **Effort**: S.

---

## HK-2: a 2-second clean is credited full ideal minutes

- **Root cause (verified)**: `backend/src/modules/housekeeping/service.ts:897-898` `actualMinutes = Math.max(1, round(...))`, so 2 seconds is recorded as 1 minute. `backend/src/modules/housekeeping/earned-time.ts:91` credits the room's ideal snapshot, not the actual time, per the owner decision of 2026-12-15 in that file's header. Nothing compares actual with ideal.
- **Fix approach**: owner decision first. Options: (a) flag only: a boolean `too_fast` on the room day or room log, shown to the manager and checker, via an expand-only migration. (b) Refuse Finish below a floor (for example 3 minutes), with a refusal test; the UX risk is real quick rooms. (c) Cap the credit at actual. This changes the 2026-12-15 decision, so I do not recommend it without the owner.
- **Kind**: policy.
- **Migration**: option (a) only: additive nullable column, with `down.sql` dropping it.
- **Rollback**: option (a): drop the flag from the release, revert; migration rollback via its `down.sql`. Option (b): revert.
- **Regression test** (for (b)): new `backend/src/__tests__/housekeeping-finish-plausibility.db.test.ts`. Start, then finish within 2 seconds. Assert refusal and no credit (`actual_minutes` stays null). Fails today: the finish is accepted. For (a), the test asserts the flag is set and the credit is unchanged.
- **Effort**: S for (b), S/M for (a).

---

## MA-BC-1: a broadcast can be raised that reaches nobody, with no warning

- **Root cause (verified)**: `backend/src/modules/job-requests/service.ts:596-673` `raiseBroadcast` returns `toDto(wr, slots)` (`:673`). It does not return eligibility. The eligibility is computed in `enqueueBroadcastNotifications` (`:878`) and then discarded. Zero eligibility comes from the skill filter in `computeBroadcastEligibility` (around `:833-844`) when no roster worker holds the skill tag. The controller `controller.ts:125-130` sends the DTO with no count. No manager-app or web code reads `eligible_count`. It is read only by the worker and checker apps (verified by grep).
- **Fix approach**: (1) compute eligibility once in `raiseBroadcast`, pass it into `enqueueBroadcastNotifications`, and return an additive `eligibility.slots[].eligible_count` in the 201 body. (2) `mobile/manager-app` new-broadcast flow (`app/requests/new-broadcast.tsx`): show a warning when the total is 0, and show the count on the request detail (which can call `GET .../eligibility`, `service.ts:~700`). Also fix the toast (MA-BC-2). (3) Optional, policy: refuse with 409 when the count is 0 unless the caller sets an explicit confirmation flag.
- **Kind**: bug for the signal and the warning. The refusal in (3) is policy.
- **Migration**: none.
- **Rollback**: revert; backend release rollback. The app change ships through a new mobile build.
- **Regression test**: new `backend/src/__tests__/job-requests-broadcast-eligibility.db.test.ts`. Hotel with no worker holding CLEANER: `raiseBroadcast` returns `eligibility.slots[0].eligible_count === 0`. With one eligible worker it returns 1. If (3) is chosen: the zero case returns 409 and no `JobRequest` row exists. Fails today: the field is absent.
- **Effort**: S for (1) and (2), M with (3).

---

## APPLE-R1: password-reset email sent to demo accounts at demo.com

- **Root cause (verified)**: `backend/src/modules/auth/service.ts:723-790` `requestPasswordReset` creates a reset token and enqueues an EMAIL outbox row to the user's address (`enqueue` near `:768`). No suppression exists. `backend/src/modules/notifications/outbox-transport.ts:127-190` `EmailTransportHandler.deliver` sends to `pinnedTo ?? user.email` (`:164-186`), with no domain check. The only configuration is `resolveEmailTransportHandler` (`:~210`), which reads `EMAIL_SERVICE`, the API key and `EMAIL_FROM_ADDRESS` (`config/env.ts:173-176`). The handler already has a benign-skip pattern ("recipient has no email on file", `:168`).
- **Fix approach**: suppress in the EMAIL handler, not at enqueue. Add an optional env value `EMAIL_SUPPRESSED_DOMAINS` (comma-separated, default empty) in `config/env.ts`, next to `:173-176`. Pass the parsed set into `resolveEmailTransportHandler` and `EmailTransportHandler`. In `deliver`, after computing the destination, if its domain (lower-cased, exact match, not `endsWith`) is in the set, log and return without calling the provider. The outbox row is then acknowledged. The notification row, token and audit log stay as they are. No schema change. Configuration is an env value, not a hard-coded address.
- **Owner decision**: confirm the domain list, and confirm that suppressing all email to that domain is wanted, not only reset mail.
- **Kind**: bug, plus configuration that the owner must confirm.
- **Migration**: none.
- **Rollback**: env: remove the key through `env-edit.sh`, then restart the backend (pre-authorised). Code: revert the commit.
- **Regression test**: new `backend/src/__tests__/outbox-email-suppression.db.test.ts`. Use a spy provider, not the real provider, so no real email is sent. Enqueue a reset-type notification for a user at a suppressed domain, run `EmailTransportHandler.deliver`, and assert the spy's `send` was not called. Controls: a user at a non-listed domain is sent once. Trap: `user@demo.com.example` and `user@xdemo.com` are not suppressed when `demo.com` is listed. Fails today: `send` is called for the suppressed domain.
- **Effort**: S.

---

## SR-17: teardown should refuse when real rows point at seeded data

- **Root cause (verified)**: `backend/src/lib/prod-demo.ts:424-440` `run()`. For a core row that points at seeded data and is not itself seeded, the code counts it into `result.nulledOutsideSeed` (`:438`) and then runs the `UPDATE` that nulls the pointer (`:439`). Nothing refuses. The script `backend/src/scripts/teardown-prod-demo.ts:4-9` says the count "should be empty -- if not, stop and look", which is a manual gate only.
- **Conflict**: `backend/src/__tests__/prod-demo-seed.db.test.ts:78-92` asserts the detach behaviour explicitly. It expects `nulledOutsideSeed['Hotel.manager_user_id'] === 1`, the real hotel kept, and its manager nulled. The file header (`:5-9`) states this as the intended design: "must be detached, never deleted". SR-17's refusal contradicts that design. The owner must choose.
- **Fix approach**: option (a), recommended: refuse by default. In `run()`, before the `UPDATE` at `:439`, if `!dryRun` and `foreign.length > 0`, throw. The throw rolls back the whole transaction. The script gets an explicit `--accept-detach <n>` flag matching the count, for the prod run. Option (b): keep the detach but require the typed count.
- **Kind**: policy. It conflicts with a test that states the owner's design.
- **Migration**: none.
- **Rollback**: revert; the teardown is a manual script, so no runtime rollback is needed.
- **Regression test**: extend `prod-demo-seed.db.test.ts`. The current `teardown removes ... detaches ...` case must change in the same commit. New assertions: a non-dry teardown without the accept flag rejects; residue is unchanged; the real hotel still points at the seeded manager; the teardown with the accept flag then detaches as today. Fails today: the first teardown succeeds without a flag.
- **Effort**: S.

---

## TEST-1: chatbot-exchange-schema-compat fails locally and dumps the env

- **Root cause (verified by reading; key names checked, values not printed)**:
  1. `backend/src/config/env.ts:922-923` calls `dotenv.config({ path: backend/.env })`. `backend/.env` defines `CHATBOT_CONFIRM_TOKEN_SECRET`, `FEATURE_CHATBOT` and `CHATBOT_PROVIDER`. The test's `load()` builds `process.env` from a snapshot plus `BASE` and the overrides, and `BASE` does not blank the secret. So dotenv loads the file's secret, and the case "REFUSES to boot with the flag ON and no secret" resolves instead of rejecting. CI has no `.env`, so CI passes.
  2. The dump: `backend/src/__tests__/chatbot-exchange-schema-compat.test.ts` `load()` returns the full parsed `Env` (`return (await import(...)).loadEnv()`). When `rejects.toThrow` fails, Jest prints the resolved value, which is the whole config including secrets, into the log.
- **Fix approach** (test only, no product change): make `load()` return nothing (`void`), so no env object reaches the promise value. Isolate from `backend/.env` with `jest.mock('dotenv', ...)` in this file, so `config()` is a no-op. Optionally blank the secret-bearing keys in `BASE`.
- **Kind**: bug (test only).
- **Migration**: none.
- **Rollback**: revert the test file.
- **Regression test**: the test file itself is the regression. With `backend/.env` present, the "REFUSES" case fails today and prints the config. After the fix it passes and prints nothing secret. Add an assertion that a failing `load` does not expose env values, for example by checking the resolved value is `undefined`.
- **Security follow-up (owner decision)**: the failing run printed real keys into a log. If that log left the machine or was pasted anywhere, rotate `CHATBOT_CONFIRM_TOKEN_SECRET` and check the other printed keys. This is an operational decision for the owner; I did not rotate anything.
- **Effort**: S.

---

## Items checked and not changed

- SR-14, SR-11/15, SR-12, SR-13, SR-4, SR-5, SR-6, SR-7 and the consistency items (CR-*) are out of scope for this pass.
- The `personal_data` field (SEC-2) is a policy question, not a fix.
- Publishing: this report is a team-facing artifact. This agent has no artifact publishing tool loaded, so it was not published. The owner or coordinator can publish it from this file.

# End-to-End Test Suite (human/agent-executable)

**Purpose.** This directory is the durable record of every end-to-end scenario that has
actually been executed against a running stack, with its exact commands, expected results,
and the real defects each one found. It exists so that a verification pass is **repeatable
by a different person, or a different AI session, with no memory of the original run** —
in particular after a production deployment.

**If you are an AI agent asked to "test the app", "verify the onboarding flow", "re-run the
E2E tests", or anything similar: read this file first, then execute the scenario files in
`scenarios/` in the order listed below.** Do not invent an ad-hoc test plan; these scenarios
encode defects that were expensive to find and are easy to regress. Add to them rather than
replace them.

> **Capacity, not correctness?** This suite verifies that behaviour is *right*. For "can the
> server handle N users", instance sizing, or benchmarking, see
> [`../performance/README.md`](../performance/README.md) instead — load testing production has
> its own safety constraints (real welcome emails, account lockouts, burstable CPU credits)
> that these scenarios do not cover.

---

## How to use this suite

1. **Bring up the stack** — `scenarios/00-environment-setup.md`. Do this first, every time.
2. **Run each scenario file in numeric order.** Each is self-contained: preconditions,
   numbered steps with copy-pasteable commands, and explicit pass criteria.
3. **Record results** in a new dated run log under `runs/` (see the template at the bottom of
   this file). Never edit a historical run log — append a new one.
4. **When you find something new**, add it to the relevant scenario file (or create a new
   scenario) in the same pass, so the next run inherits it. A defect found but not written
   down here will be found again from scratch.

### Rules that make this trustworthy

- **Verify at the data layer, not just the UI or the API response.** Several defects in the
  history below returned `200 success` while writing nothing, or wrote the wrong thing.
  A green response is not evidence; a database read is.
- **Never substitute a direct DB write for the path under test.** If the real path can't run
  (e.g. missing credentials), record that as a gap — do not work around it and report a pass.
  Seeding *unrelated* prerequisites via Prisma is fine and is called out where intended.
- **Distinguish three outcomes**: a real code defect, an environment/config problem, and
  something you could not test. Conflating these has produced false "all clear" reports before.
- **Re-check citations.** File paths and line numbers in these docs drift. Confirm before
  relying on one.

---

## Scenario index

| # | File | Covers |
|---|---|---|
| 00 | `scenarios/00-environment-setup.md` | Stack bring-up, migrations, seed data, teardown |
| 01 | `scenarios/01-onboarding-happy-path.md` | Worker/Checker create → docs → submit → approve → assign |
| 02 | `scenarios/02-manager-rm-onboarding.md` | Manager & Regional Manager lifecycle, approval hierarchy |
| 03 | `scenarios/03-authorization-isolation.md` | Review Queue isolation, cross-scope denial, role gating |
| 04 | `scenarios/04-document-upload-s3.md` | Real multipart upload → S3 → presigned retrieval, rejections |
| 05 | `scenarios/05-race-conditions.md` | Concurrency: approve/reject, double-submit, reassignment |
| 06 | `scenarios/06-edge-cases-ambiguity.md` | Deactivation, reassignment, stale state, feature flags |
| 07 | `scenarios/07-frontend-ui-playwright.md` | Browser-driven UI walkthrough (Playwright). **All 9 steps run live 2026-09-02.** Role-gated nav, onboarding checklist, real uploads, client-side guards, submit-for-review, manager review→modal→approve, double-click race, negative nav all confirmed. Closed three stale "known defect" notes (worker submit 403, six-not-seven file inputs, "no assign UI"); found and fixed one real defect (Step 9 — `updateUserRole`'s Manager/RM branches never synced `EmploymentRecord`, leaving a freshly-assigned RM invisible in every user listing including their own) |
| 08 | `scenarios/08-known-gaps-and-next.md` | Open defects, untested areas, what to cover next time |
| 09 | `scenarios/09-retention-sweep.md` | Retention sweep job |
| 10 | `scenarios/10-calendar-shift-summary.md` | Calendar / daily shift summary |
| 11 | `scenarios/11-daily-consent-gate.md` | Daily consent gate: enforcement, escape hatches, day rollover |
| 12 | `scenarios/12-checker-photo-evidence-and-rework.md` | Checker photo evidence, rework loop, escalation, ADR-069 metric exclusion |
| 13 | `scenarios/13-language-and-rtl.md` | Six UI locales, RTL rendering. **Run live 2026-09-02** — found and fixed two real defects (login response missing `preferred_language`; a stale frontend `reconciled` flag) that together left every non-default-language user in the wrong language/direction until a manual reload |
| 14 | `scenarios/14-payslip-requests.md` | Payslip request intake, manager fulfilment, IDOR guard, cross-group fulfil denial. **Run live 2026-09-02** — no defects found |
| 15 | `scenarios/15-re-onboarding.md` | `DEACTIVATED → PENDING` re-onboarding (contract expired), vs. `reactivate()` (contract still valid); document preservation; nav lockout. **Run live 2026-09-02** — no defects found |
| 16 | `scenarios/16-push-notification-delivery.md` | Push delivery end to end: token registration, APNs topic/environment, outbox fan-out, invalid-token pruning |
| 17 | `scenarios/17-email-delivery.md` | Email delivery end to end: handler resolution, sending-domain authentication, recipient/body shapes, bounce blindness |
| 18 | `scenarios/18-worker-room-log-and-room-first-check.md` | Worker's room log, one-room-per-day collision, room-first inspection picker + per-role scope matrix, rework state round-trip |
| 19 | `scenarios/19-admin-creates-any-role.md` | Admin creates regional_manager/manager/worker/checker directly (2026-09-01/02 RULE A amendment); admin-creates-admin still refused; skills validation. **Partially verified** — see the file's own status note |
| 20 | `scenarios/20-archive-delete-scope-vacating.md` | Deleting a user/hotel/group must not leave ghost assignments or dangling scope pointers; an archived hotel/group must confer no scope, fresh login or stale token alike. **Run live 2026-09-02** — 5/6 steps passed as designed (one stronger than predicted); found and fixed a real defect (`assign()` would bind a live manager/RM to an archived target) |
| 21 | `scenarios/21-orla-field-conversations.md` | The thirteen conversations the owner had with Orla in real use on 2026-09-15, verbatim: day summary, new-account link, copy/history, German phone numbers, scheduling a manager, cancelling a shift, team work summary, the daily cap, room counts. **Run live end to end 2026-09-15: 19/19** (real app, login, consent, live model, database) — found and fixed four product defects, including a claimed schedule change that nothing made |
| 22 | `scenarios/22-orla-rota-and-everyday-tools.md` | Swap a shift, apply a dictated plan (absences + shifts), withdraw a worker's absence, staffing requests list/cancel, team rooms today, fixing a logged room, own phone number, worker boundary. **Executable:** `backend/scripts/chatbot-e2e-conversations.ts` runs 21 and 22 (manager, worker, regional manager, admin) through the real app, login, consent, live model and database; `frontend/e2e/orla-live.spec.ts` covers Copy, History and the pre-filled form in a real browser |
| 23 | `scenarios/23-manager-app-auth-and-capability-gating.md` | **Manager app.** Sign-in and role admission (worker/checker sent to a wrong-app screen *by name*); RM sees everything a manager sees plus the org chart; no quality write, no room-log write, no master data for manager/RM — each asserted in the UI **and** at the API; onboarding lockout; archived hotel confers no scope. Records `FEATURE_GD02_MATRIX` state against `SIR-CRM-020` rather than asserting either outcome |
| 24 | `scenarios/24-manager-app-rota-and-operations.md` | **Manager app.** The rota: agenda opens on the *Berlin* day from a device in another timezone; long-press drag moves a placement, verified by a Postgres read; a drop off-strip or on the origin day sends nothing; the accessibility action performs the same move; vacation-without-reason refused; cancelled placements stay visible; requests/broadcasts as one list; attendance verification writes all four fields and cross-scope returns 403 (that route has **no** role gate — the service is the whole boundary) |
| 25 | `scenarios/25-manager-app-people-and-platform.md` | **Manager app.** Review queue scoped, proven with **two** groups; worker approval = one history row; manager approval = two steps, verified by reading `Hotel.manager_user_id`; `role` in a user PUT refused at the boundary; six locales + RTL with no raw keys; 375pt with the width *measured*; airplane mode readable; `PushToken.app = 'MANAGER'` with a real provider send |
| 26 | `scenarios/26-manager-app-dto-contracts-and-history.md` | **Manager app.** The round-3 DTO-contract class: a placement that nests its worker and hotel instead of two cuids; the `/users` page-size cap that made every name on the rota fall back to a cuid; a filter chip (`ASSIGNED`) that is not in the enum and rejected the whole list; a page-size parameter the server silently drops; `worker_name` on an assignment detail that `enrichContext()` declared and never assigned; a blocklist row that names a person, and the User cuid that 404'd every add; a cancellation reason verified in Postgres; and the History tab that was **empty by construction** for every role that could open it, with scope asserted four ways. **Run live 2026-09-23: 10/10** — found two *test-suite* defects in scenario 23 (two steps asserting routes that do not exist, so they 404'd for every caller and proved nothing) |
| 27 | `scenarios/27-manager-app-hr-analytics-and-leaderboards.md` | **Manager app.** The read surface that had no scenario: HR contract list scoping (worker refused outright; a manager with **no scope claim** gets zero rows); analytics that fail closed by **data** (200 with every figure zero) while the hotel-keyed endpoints fail closed by **status** (403) — both safe, and the asymmetry recorded so neither is "fixed" into the other; and the **two** leaderboards, where a worker is refused `/analytics/leaderboard` but allowed `/quality/leaderboard` per `ADR-067`, seeing only their own group and no contact fields. **Run live 2026-09-23** |
| 28 | `scenarios/28-manager-app-creation-and-dispatch-lifecycle.md` | **Manager app.** The write surface: raising a request only for a hotel you hold; why an end time **before** the start is correct (an overnight shift — do not "fix" it); placement refused unless the worker is eligible, which is resolved from the employment record's group and **not** the `HotelWorker` roster (nothing in the API writes that table at all); and the real-path fixture chain that finally made scenario 24's cross-scope attendance step executable. **Run live 2026-09-23** |
| 29 | `scenarios/29-room-board-cutover.md` | **Room board, end to end.** Occupancy (app and Orla) → cleaner Start/Finish → checker clean or send back at any score → rework back to inspection, read at the data layer each step; and the `FEATURE_ROOM_BOARD` switch retiring the typed Orla tools (the cutover and its rollback). **Not yet run live** |

**Start with 00. Then 01-22 in order (skipping 08), then the manager-app set 23-28.** Scenarios 21-22 are also automated end to end
by `backend/scripts/chatbot-e2e-conversations.ts` (paid model calls, not in CI). 08 is not a test — it is the backlog and the
"what we still haven't checked" list. Read it at the end of a run and update it.

> **18 changes how an inspection starts.** Until 2026-09-01 a checker picked a
> worker and typed a room number in free text; they now pick a room from the
> rooms workers actually logged, and the worker is auto-filled. 12 still owns
> the evidence/rework assertions — including the rework **auto-pass** added in
> the same change, which corrected a dead end where nothing could move a room
> out of `NEEDS_REWORK`.

### What a device has to check

`DEVICE_VERIFICATION_CHECKLIST.md` inventories what no scenario here can
execute: gestures, multipart uploads, push delivery, OS permission dialogs,
RTL text, and offline behaviour. The manager app's suite is large and says
nothing about any of it. Read it before signing off a mobile release.

## Known coverage gaps (recorded 2026-08-22, extended 2026-08-25, all closed by 2026-09-02)

The three shipped-features-with-no-scenario originally listed here (`13-language-and-rtl.md`,
`14-payslip-requests.md`, `15-re-onboarding.md`) are now all written **and run live** — see
the scenario index above. 13's pass found and fixed two real defects (a fresh login rendering
in the wrong language/direction until a manual reload); 14 and 15 found none. `runs/
2026-09-02-fifth-pass-scenarios-13-14-15.md` has the full results.

`19-admin-creates-any-role.md` and `20-archive-delete-scope-vacating.md`, written the same
day for two more shipped-with-no-scenario features (the RULE A creation-hierarchy amendment,
and the delete/archive scope-vacating fixes), are also now **fully run live** — 19's earlier
"partially verified" note is stale; every step has since been run, finding and fixing one more
real defect (Step 5's mismatched-hotel/group case). 20 found and fixed a defect of its own
(`assign()` would silently bind a live manager/RM to an archived hotel/group). Between 13's,
19's, and 20's own findings, plus the earlier same-day passes on 07 and the original
post-deploy run, **this single day's testing found and fixed seven real, previously-unknown
defects** across the codebase — see each scenario's own "New defects found" section, and the
five run logs dated 2026-09-02, for the complete list.

**`16-push-notification-delivery.md` was written on 2026-08-28** and is no longer a gap — see
the scenario index above. It was written the expensive way: the missing scenario is exactly
what let a placeholder APNs bundle ID take out 100% of iOS push, for both apps, undetected for
as long as it stood. Every observable inside the system stayed green.

The welcome-email-on-account-creation path (PR #508) landed after the newest run log and is not yet
exercised by any scenario. Login throttling (`ADR-070`, PR #509) was exercised ad-hoc on
2026-08-25 (`runs/2026-08-25-checker-app-login-verification.md`: 401 through attempt 10, 429 with
`Retry-After: 900` on attempt 11, enforced ahead of the bcrypt compare so the correct password is
refused during the window) — but it still has no scenario file of its own.

**Mobile screen coverage is new and thin.** The
2026-08-25 mobile flow verification (`runs/2026-08-25-mobile-app-flow-verification.md`) found eight
defects, five of them living in `.tsx` files that passed typecheck — contract download threw on
every attempt, onboarding submission 404'd, marking a vacation always failed, and a checker saw the
tail of a cuid where a worker's name belonged. None were caught by a green suite, because the jest
configs collected only `**/__tests__/**/*.test.ts` and no suite could reach a screen.

Both apps' `jest.config.js` now add a second `components` project that collects `*.test.tsx`, and
it does run — 150 tests in `checker-app`, 210 in `worker-app`, verified both in CI and from a clean
checkout on 2026-08-25 (`runs/2026-08-25-checker-app-login-verification.md`). Screen coverage is
still partial — most screens have no component test — so "the mobile tests pass" remains weak
evidence about any particular screen.

A 2026-08-25 pass on the checker app's sign-in
(`runs/2026-08-25-checker-app-role-gate.md`) found that its role allow-list was consulted only on
the login screen, after the auth store had already been populated — so a restored session of any
role came back on every launch unchecked. The gate now lives in the store. The lesson generalises:
a client-side check that runs *after* state is set is not a gate, because the navigation guard
watches that same state.

A second build-level trap, found from a real iOS build on 2026-08-26: both mobile apps defaulted to
Expo's dev-server port 8081, and when worker-app's server holds it, `expo run:ios` in `checker-app`
can skip starting a server and bake 8081 into the build — so a checker build serves worker-app's
JavaScript. The apps look alike enough that this reads as a checker-app bug. `checker-app` now sets port 8082 in
three places, because each start path bypasses the others: `--port` in its npm scripts,
`RCT_METRO_PORT` in a committed `.env` (for `npx expo …` run directly), and a config plugin that
writes the export into `ios/.xcode.env` on each prebuild (for builds started from Xcode, where the
port is compiled into `RCTBundleURLProvider.mm` and no Expo CLI runs at all).
`src/__tests__/dev-server-port.test.ts` guards all three. The first fix covered only the scripts and
the failure came straight back. **Before believing any mobile finding, confirm which app's bundle you are actually
running.**

The 2026-08-27 checker check-in run (`runs/2026-08-27-checker-checkin-and-worker-picker.md`) is the
clearest case yet for testing against a live API rather than fixtures. A client-side gate had been
written on the assumption that `GET /attendance` is self-scoped — it is not for a checker, which
backs the verification queue and returns other workers' rows. The unit tests shared the assumption
and passed; the first real response disproved it. **A fixture written from the same belief as the
code under test proves only that the belief is self-consistent.**

One caution from that run, about diagnosis rather than coverage: a jest-expo preset error blamed on
a missing dependency turned out to be a locally-broken `node_modules` (`--legacy-peer-deps`
suppresses the peer install `react-native` relies on), not a repository defect. Reproduce a
dependency failure in a clean worktree, and check what CI did on the base commit, before believing
it.

Push is the newest and most consequential of these: the 2026-08-25 run (`runs/2026-08-25-auth-and-push-verification.md`) found that no device had ever registered a token, and that a `DELIVERED` PUSH outbox event does not mean a device received anything — `PushTransportHandler.deliver()` returns early without throwing when the recipient has no devices, and the worker marks any non-throwing deliver as `DELIVERED`. **Do not read outbox status as evidence that push works.** A scenario here has to assert on a real device token and a real provider response, not on event status.

---

## Governing specifications

These scenarios verify behaviour defined by:

- `docs/14-governance/architecture-decisions/ADR-065-hierarchical-onboarding-gate.md` —
  the onboarding gate, approval hierarchy, post-activation assignment, document checklist
- `docs/14-governance/architecture-decisions/ADR-066-worker-document-malware-scan-position.md` —
  malware-scan seam on the WorkerDocument upload path
- `docs/03-modules/onboarding/MODULE_SPEC.md` §6.2, §6.8, §6.9 — document requirements,
  hierarchical gate, UI surfaces
- `ADR-022`/`ADR-023`/`ADR-025` — employment-record scope grain, HotelGroup/Hotel assignment FKs
- `ADR-036` — optimistic concurrency as the platform standard
- `ADR-029` — single-commit outbox / transactional side-effects
- `ADR-044` — the HR contract-scan malware hook (sibling precedent to ADR-066)
- `ADR-067` — worker visibility of the quality leaderboard (own hotel group, non-contact fields)
- `ADR-068` — Ukrainian added to the consent notice languages; the notice follows the selected language
- `ADR-069` — rework is a new assignment linked to the original, with 20-minute escalation (scenario 12)
- `ADR-070` — bounded per-account login throttle (defense-in-depth alongside edge rate limiting)

When a scenario's expected result contradicts one of these, **the specification wins** and the
scenario is the thing to correct — unless investigation shows the spec itself is wrong, in which
case stop and escalate rather than editing either silently.

---

## Run-log template

Create `runs/YYYY-MM-DD-<context>.md` (e.g. `runs/2026-08-20-post-prod-deploy.md`):

```markdown
# E2E Run — YYYY-MM-DD — <context, e.g. "post-production-deploy">

- **Commit under test:** <git rev-parse --short HEAD>
- **Environment:** local dev / staging / production
- **Executed by:** <person or agent>
- **Stack versions:** backend <x>, frontend <y>, Postgres <z>

## Results

| Scenario | Result | Notes |
|---|---|---|
| 00 Environment | PASS/FAIL | |
| 01 Happy path | PASS/FAIL | |
| ... | | |

## New defects found
1. <symptom> — <file:line> — <severity> — <filed where?>

## Could not test
1. <what> — <why> — <what would be needed>

## Scenario files updated this run
- <which, and what was added>
```

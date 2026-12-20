# QA review: classification of the 2026-12-20 full-traversal findings

- **Scope:** every finding ID in `findings-index.md` (plus the `findings-raw.md` and agent-file detail it cites), classified against the E2E suite in `docs/10-testing/e2e/`.
- **Reviewer:** QA (read-only review; no code, scenario or fixture was changed). Scenario and backlog updates are listed below, not applied.
- **Stack under review:** production (`deepcleaninghub.de`, tenant tag `demo-20261220`), per `runs/2026-12-20-full-traversal/AGENT_BRIEF.md` and `write-ledger.md`. The suite's scenario 00 assumes a local stack; this run's environment must be recorded as production in any run log.
- **Read set:** `README.md`, `scenarios/08-known-gaps-and-next.md`, scenario headings for 00-30, scenarios 11, 12, 13, 14, 23-30 in detail, `findings-index.md`, `findings-raw.md`, `agent-*.md`, `apple-reviewer-path.md`, `write-ledger.md`.

## Evidence legend

- **DATA-LAYER**: a stored value read back from the database. **No run source records a database query or read-back.** A case-sensitive grep for `psql`, `SELECT`, Postgres and Prisma finds only an RDS snapshot in `write-ledger.md` and an unresolved suggestion in `agent-worker.md` line 222. No finding in this run is DATA-LAYER.
- **API-RESPONSE**: a value read from an API status or body. This is not a database read. The index labels some of these "Passed (data layer)" (lines 130, 148, 151). In this review they are re-labelled API-RESPONSE.
- **UI-ONLY**: a screenshot or an on-screen observation, including chat transcripts.
- **STATIC**: code, config or document reading only.
- Mixed evidence is written as "A + B" and the weakest link is named in the detail.

## Classes

- **NEW**: not in the suite's scenarios, known-gaps file or history.
- **KNOWN**: already recorded in `08` or in a scenario's defect list or "Knowingly untested" section. Cited.
- **REGRESSION**: the suite's history says fixed, and the symptom is back. **No finding in this run meets that test.** Closest candidates are noted in the detail and in the table.
- **REFUTED**: the index says so, or the evidence shows it is not a defect.
- **SEED-ARTIFACT**: caused by how the demo tenant was seeded.
- **PASS** and **CAPTURE** are not counted as defects.

## Needs-repro rule applied

A finding needs a reproduction before fixing if it is ranked high and its evidence is only an API status or body, only a screenshot whose cause is unknown, or only static reading. Where a finding is marked YES below for another reason (medium severity, unverified or single observation), the detail says why.

## Global observations

1. **No database read-back exists in this run.** Every "passed (data layer)" line in `findings-index.md` (lines 130, 148, 151) is an API read-back. Treat them as API-RESPONSE. A suite-grade pass needs a Postgres read, per the rules in `README.md`.
2. **Index conflict on CK-4.** The checker section (line 83) lists it as ✔. Wave 4b (line 176) lists "MA-1, CK-4" as refuted, because "◀ Hotel CRM" is iOS's back-to-previous-app link. This review uses REFUTED, but the index should be fixed to one status.
3. **F-002 is not in the index.** It appears only in `findings-raw.md` (line 8). `agent-web-manager.md` WM-18 refutes it. Treat F-002 as REFUTED.
4. **Scenario 26 cites a gap that `08` does not contain.** `26-manager-app-dto-contracts-and-history.md` lines 296-302 say the web hotel-detail failure is "recorded as a gap in `08-known-gaps-and-next.md`". `08` has no such entry (grep for "Failed to load" finds only history rows). This run supplies HTTP status for the hotel-group failures (WSTAFF-16: 403 on `GET /crm/hotel-groups`), so the gap can be closed in `08` with evidence.
5. **Scenario 11's recovery claim is contradicted.** Scenario 11 line 54 says a gated lockout is "recoverable only by reinstalling the app". APPLE-K1 shows a reinstalled app opens signed in as the previous user, so reinstall does not clear the state the claim relies on.
6. **Scenarios 29 and 30 are partly exercised but still marked "Not yet run live".** This run covered room occupancy, checker verification, rework and a broadcast on production (wave 3 and checker follow-up). Status lines (`29` line 12, `30` line 14) should be updated, with the scope stated.
7. **WSTAFF-9's 0% completion may be RM-LB-1's seed artifact.** The stored `WorkerOverallRating` aggregate was recomputed on 2026-12-19T23:53Z (`write-ledger.md`). Ratings of 150 and 140 on a 0-100 scale are not explained by the seed and remain open.
8. **The "completion above 100%" history row is not this run's finding.** `08` §6 (line 305) records `completion_rate` above 100% as fixed in `87c565c`. WSTAFF-9 reports *rating* above 100 and completion *0%*. The metrics differ, so it is not a regression, but the same rework-denominator code should be checked when WSTAFF-9 is fixed.
9. **One REGRESSION candidate.** WSTAFF-6 recurs the stale-copy-for-active-workers class that `08` §1 item 3 records as fixed on 2026-08-12. The status description was fixed, but an ACTIVE worker still sees an upload instruction on `/onboarding`. Treat it as a candidate until the fix's exact scope is read. W-DOC is the same class on the mobile Documents screen, and it is recorded as NEW because `08` §1 item 3 covered web only.
10. **Recurring class: response leakage.** `08` §6 records `password_hash` leaking through responses three times, then a structural backstop. SEC-2 is a new instance of the same class (special-category fields in a PATCH response), and the backstop does not cover it. This is a recurrence, not a regression.

## Classification table

Columns: ID · class · evidence · cite · needs-repro?

### Security

| ID | class | evidence | cite | needs-repro? |
|---|---|---|---|---|
| SEC-1 | NEW | API-RESPONSE: 409 "already in use" from a clashing address, read as "authz passed"; rm1 control 403. No successful change observed. Index ✔⚖ | findings-raw SEC-1; agent-static-security SEC-1 (`users/service.ts:674-735`); `25` Step 5 covers only PUT role, no email scenario exists | **YES**: high, no successful write observed; reproduce with a non-clashing address on a local stack and read the email back from Postgres |
| SEC-2 | NEW | API-RESPONSE: PATCH `/employees/:id` 200 returns `konfession`, `disability_status`, `personal_data` keys; values null for seeded people | findings-raw SEC-2; review-security SR-2; `25` Step 5 (PUT only); `06` line 131 (nationality only) | **YES**: high and API-only; reproduce with a populated special-category record and check the response keys and values |
| SEC-3 | NEW | API-RESPONSE: checker gets 200 on other-group blocklist; lists were empty, so no data exposure observed | agent-api-probe lines 60; agent-static-security SEC-3; review-security SR-3; `26` Step 8 (admin and manager only) | **YES**: high; the gate failure is shown, the data exposure is not. Seed a non-empty blocklist and reproduce |
| SEC-4 | NEW (adjacent to KNOWN `08` §2 item 1) | API-RESPONSE: worker gets a status answer from `/retention/eligibility`. Existence oracle not demonstrated | agent-api-probe line 61; agent-static-security SEC-4; `08` lines 37-41 fixed the audit-log route only; `09` has no eligibility step | NO (low) |
| SEC-5 | NEW | STATIC: RM creator escape hatch never expires (`users/service.ts:1084`) | agent-static-security SEC-5 | NO (low; reproduce before fix) |
| SEC-6 | NEW | STATIC: route comment and gate drift (`users/routes.ts:101-103`, `crm/routes.ts:42,44`); no runtime bypass | agent-static-security SEC-6 | NO (low) |
| SEC-7 | NEW | STATIC: HR bodies lack zod schema; malformed `start_date` yields 500 | agent-static-security SEC-7 (`hr/controller.ts:8,187`) | NO (low) |
| API-1 | NEW (product decision) | API-RESPONSE: checker `/crm/hotels` returns 13 hotels across 6 groups, with addresses and manager ids | agent-api-probe lines 66-76; review-security SR-8 | NO (medium; decision needed on checker scope) |
| WM-11 | NEW (decision) | UI-ONLY + API-RESPONSE: manager sees and can open staff of other hotels in the group. Read is group-grain by design (SR-10). Sibling-hotel *write* (deactivate) unconfirmed | agent-web-manager line 131; review-security SR-10; `25` Step 6 (manager app only); `03` | **YES**: high; the write path is the unconfirmed part |
| WM-10 | NEW | API-RESPONSE: `billing_info` in hotel-group responses for managers. Content not known | agent-web-manager line 128; review-security SR-9; `MA-20` | **YES**: billing data; confirm content class before rating |
| MA-20 | NEW (same class as SR-9 / WM-10) | API-RESPONSE: mgr12 `GET /crm/hotel-groups` includes `billing_info` and RM vacancy fields | agent-manager-shots lines 109; findings-index line 139 | **YES** (same reason as WM-10) |
| WSTAFF-3 | NEW | UI-ONLY (pages render) + API-RESPONSE (full records served, per index) | agent-web-staff; `07` Step 8 covers only onboarding review-queue direct URL | NO |
| WSTAFF-4 | NEW | UI-ONLY + API-RESPONSE (same as WSTAFF-3, `/requests`) | agent-web-staff; `07` Step 8 | NO |
| SR-16 | NEW | API-RESPONSE: checker `GET /quality/leaderboard/by-hotel/:id` returns other-group named rows; analytics variant refused (403) | review-security line 21; `27` Step 4 covers only the analytics variant (line 103-122) | NO (rows with names observed; medium) |
| MASS-1 | REFUTED | API-RESPONSE: extra fields stripped on `PUT /auth/profile`; role unchanged after re-login | findings-raw MASS-1 | NO |
| IDOR | REFUTED | API-RESPONSE: cross-hotel and cross-group reads refused (403) for manager, RM, worker | agent-api-probe; agent-web-rm; `03` covers | NO |

### Bugs and broken flows

| ID | class | evidence | cite | needs-repro? |
|---|---|---|---|---|
| WSTAFF-5 | NEW | UI-ONLY (checker History → Details dead end) + API-RESPONSE (403) | agent-web-staff line 133, 49; `26` Step 10 covers the manager-app History tab only | NO |
| WM-1 | NEW (T3) | UI-ONLY: chat transcript, "who is working today?" lists 20-29 Dec shifts and a cancelled one. Same as MA-ORLA-1 | agent-web-manager line 88; `21` S07 covers cancel action, not schedule read answers; `22` has no read-answer case | **YES**: high; LLM answer, needs a deterministic tool-output check |
| WM-2 | NEW | UI-ONLY: "Copy from previous day" staged Clean status onto a new day. `write-ledger` shows 24 rows saved | agent-web-manager line 94; `30` Step 10 checks assignments only | **YES**: confirm RoomDay status in the database |
| WM-13 | NEW | UI-ONLY: "Start shift" enabled on a shift dated 29 Dec | agent-web-manager line 139; no scenario covers future-dated start | **YES**: confirm the server accepts the start |
| WM-16 | NEW | UI-ONLY: zero rows on first pass, not reproduced on second | agent-web-manager lines 149-150 | **YES**: not reproduced consistently |
| WSTAFF-9 | NEW (partly SEED-ARTIFACT for 0% completion) | UI-ONLY: rating 150 and 140 on a 0-100 scale; completion 0% on every row; dashboard disagrees | agent-web-staff lines 157-161; `08` §6 line 305 is a different metric; RM-LB-1 | **YES**: read `WorkerOverallRating` from the database |
| WSTAFF-12 | NEW (T3) | UI-ONLY: Orla "upcoming shifts" answer wrong (marked to verify) | agent-web-staff line 175 | **YES** (unverified) |
| WSTAFF-15 | NEW | UI-ONLY: "View payslips" leads to a blank page | agent-web-staff line 193; `14` Step 6 says the UI was not run | NO (blank page observed; cause unverified) |
| WSTAFF-6 | REGRESSION (candidate) | UI-ONLY: ACTIVE worker on /onboarding sees "Your onboarding is complete" followed by "Please upload all required documents" and Upload buttons. `08` §1 item 3 was fixed 2026-08-12 ("status-aware" description); the upload instruction is the part not covered | agent-web-staff lines 139-143; `08` line 20 (§1 item 3); `07` Step 8 lines 141-142 | **YES**: confirm which string the fix covered, then reproduce on the same account |
| WSTAFF-13 | NEW | UI-ONLY (marked to verify): attendance "Today" filter | agent-web-staff line 84 | **YES** (unverified) |
| WSTAFF-16 | NEW | API-RESPONSE: 403 from `GET /crm/hotel-groups` on worker pages; UI shows "Failed to load" | agent-web-staff lines 199-203; `26` lines 296-302 (open hotel-detail failure gap) | NO (low) |
| W-006 | NEW | UI-ONLY: Sign Out below the fold; first two taps did nothing (Maestro taps) | agent-worker W-006 | **YES**: confirm by hand, the tap tool may be the cause |
| W-003 | NEW | UI-ONLY (device): Grant on consent lands on the consent screen, not home | agent-worker W-003; `11` Step 10 is web only | NO |
| W-DOC | NEW (dup W-R1, MA-27) | UI-ONLY screenshot: ACTIVE employee told 6 documents missing | shots/worker/60-documents.png; agent-worker line 150; `01`/`15` checklist applies to pending applicants | **YES**: high and screenshot-only. Read `missing_categories` for an ACTIVE account from the API and the database |
| W-013 | REFUTED | UI-ONLY: "non-demo" session was the App Review demo account | agent-worker | NO |
| RM-LB-1 | SEED-ARTIFACT | API-RESPONSE: stored aggregate computed before history existed; recomputed on 88 people | findings-index line 52; write-ledger 2026-12-19T23:53Z | NO |
| RM-ORLA-1 | NEW (T3) | UI-ONLY: "how many people are working today across my hotels?" asks which hotel, no count | agent-web-rm line 78 | **YES**: check the tool choice for an RM with several hotels |
| RM-UI-1 | NEW (product question) | UI-ONLY: Deactivate shown on ACTIVE user for RM. SR-14 disputes premise (state machine allows ACTIVE→DEACTIVATED) | agent-web-rm line 90; review-security SR-14; `06` §A covers manager only | **YES**: confirm server behaviour and the intended rule |
| RM-NAV-1 | NEW (T2) | UI-ONLY: `/inspections` and `/rooms` render by URL for RM; data scoped | agent-web-rm; `07` Step 8 covers only onboarding review-queue | NO (low) |
| WM-3 | NEW | UI-ONLY: copy-from-previous-day staging unclear | agent-web-manager | NO (low) |
| Q-1 | REFUTED | Seed gap (no broadcast seeded); workers see broadcasts | agent-web-rm | NO |

### Copy, i18n, consistency, accessibility

| ID | class | evidence | cite | needs-repro? |
|---|---|---|---|---|
| F-001 | NEW | STATIC (`backend/src/modules/consent/service.ts:63`) + UI-ONLY (bracketed placeholders in §2 of the notice) | findings-raw F-001; apple-reviewer-path row 3; `11` Step 9 checks language code only (lines 161-180) | NO (screen and source agree) |
| WSTAFF-1 | NEW (dup F-001) | UI-ONLY (web confirmation) | agent-web-staff line 108 | NO |
| WSTAFF-2 | NEW | UI-ONLY: consent notice German-only under English UI (web) | agent-web-staff line 115; `13` line 106 defers to `11` Step 9 | NO |
| W-002 | NEW (dup WSTAFF-2, app) | UI-ONLY (worker app) | agent-worker line 49 | NO |
| WSTAFF-10 | NEW | UI-ONLY: Settings in DE/AR leave English strings | agent-web-staff line 163; `13` and `25` Step 7 check raw keys only | NO |
| WSTAFF-11 | NEW | UI-ONLY: RTL floating Orla button covers a settings control | agent-web-staff line 169; `23` Step 1 has no layout check | NO (low) |
| WSTAFF-7 | NEW | UI-ONLY: refusal pages inconsistent or blank for worker | agent-web-staff line 145 | NO (low) |
| WSTAFF-8 | NEW | UI-ONLY: mixed date and time formats (dashboard, profile, notifications) | agent-web-staff line 151; `21` and `27` mention formats only | NO |
| WM-4 | NEW (dup WSTAFF-8) | UI-ONLY | agent-web-manager | NO |
| WSTAFF-14 | NEW (T2) | UI-ONLY: `/rooms` and `/inspections` render for roles the sidebar hides them from | agent-web-manager line 143; `07` Step 8 | NO |
| WM-14 | NEW (dup WSTAFF-14) | UI-ONLY | agent-web-manager lines 52-53, 143 | NO |
| WM-5 | NEW | UI-ONLY: POSITION column not translated | agent-web-manager | NO (low) |
| WM-6 | NEW | UI-ONLY: users status filter inconsistent ("Deleted" label) | agent-web-manager line 64; `20` covers delete semantics, not the label | NO (low) |
| WM-7 | NEW | UI-ONLY: raw permissions block on user detail | agent-web-manager | NO (low) |
| WM-8 | NEW | UI-ONLY: attendance detail copy | agent-web-manager | NO (low) |
| WM-9 | NEW | UI-ONLY: naming of requests vs broadcasts vs assignments | agent-web-manager | NO (low) |
| WM-12 | NEW | UI-ONLY: hotel rooms-today copy | agent-web-manager | NO (low) |
| WM-15 | NEW | UI-ONLY: "Failed to load this user" for an out-of-scope user (misleading) | agent-web-manager lines 146-147, 166 | NO (low) |
| F-003 | NEW | STATIC: two different ExportMyDataCard components | findings-raw F-003; review-consistency | NO (low) |
| UI-1 | NEW | UI-ONLY: mobile login button looks disabled; header says "Hotel CRM / Worker Portal" | findings-index line 75 (screenshot 12-after-signout.png) | NO (low) |

### Checker app and room board

| ID | class | evidence | cite | needs-repro? |
|---|---|---|---|---|
| CK-3 | NEW (T3) | UI-ONLY: Orla says "Demo Alsterhof has no room list yet" while the board shows 6 workers in progress | agent-checker line 40; `29` Step 10 covers INSPECTION room list only | **YES**: high; reproduce the Orla answer against the same room state |
| CK-2 | NEW | UI-ONLY: tapping a worker card does nothing (2 tries) | agent-checker lines 26, 35-36 (marked unverified) | **YES**: high and unverified; check by hand before assigning to an engineer |
| CK-1 | NEW | UI-ONLY: board link "Use the room picker" opens "Select a worker" | agent-checker line 33 | NO (medium, copy) |
| CK-4 | REFUTED (conflict) | iOS back-to-previous-app link (wave 4b) | findings-index lines 83 vs 176 | NO. Index conflict to resolve |
| CK-5 | NEW (= CR-3, F-001 family) | UI-ONLY: English title and buttons over German legal text | agent-checker | NO |
| CK-GAP | SEED-ARTIFACT | seed check-ins in the future; fixed and backdated 49 check-ins | findings-index line 85; write-ledger 2026-12-20T00:09Z | NO |
| HK-1 | NEW | API-RESPONSE: start room lacks the "shift has started" check that finish applies (`rooms/service.ts:229`) | findings-index line 86; `18` Step 2 and `29` Step 5 do not test future check-in | NO (low; add a regression test when fixed) |
| CK-NOTE | REFUTED | "non-demo" checker is the App Review demo account | agent-checker | NO |
| CK-6 | NEW | API-RESPONSE: stored NEEDS_REWORK with score 75; STATIC: `board-inspection.ts` `scoreVerdict` ≥70 labels PASSED | write-ledger 13:01Z; findings-index line 154; `12` lines 136-143 document score independence (by design) | **YES**: UI label check on the checker screen |
| TD-1 | NEW (process) | STATIC: teardown does not delete S3 objects | findings-index line 155; write-ledger | **YES**: confirm objects remain under seeded assignment ids |

### Worker app screenshot review (W-R)

| ID | class | evidence | cite | needs-repro? |
|---|---|---|---|---|
| W-R1 | NEW (dup W-DOC) | UI-ONLY | agent-worker line 150 | YES (see W-DOC) |
| W-R2 | NEW | UI-ONLY: "No Active Contract" for an ACTIVE employee. `01`/`02` approval gate requires an ACTIVE contract, so the state may be seed-made | agent-worker line 155; `08` §3 (HR contract flow partly covered) | **YES**: read the contract row; decide seed artifact vs product bug |
| W-R3 | NEW (dup WSTAFF-8) | UI-ONLY: five date formats across screens | agent-worker line 160 | NO |
| W-R4 | NEW | UI-ONLY: upload button hierarchy | agent-worker line 165 | NO |
| W-R5 | NEW | UI-ONLY: "Take photo" label (a11y) | agent-worker line 170 | NO |
| W-R6 | NEW | UI-ONLY: upload control flow | agent-worker line 175 | NO |
| W-R7 | NEW | UI-ONLY: amber banner text (a11y) | agent-worker line 180 | NO |
| W-R8 | NEW | UI-ONLY: Back link position differs | agent-worker line 185 | NO |
| W-R9 | NEW | UI-ONLY: no Back link and no active tab on three screens | agent-worker line 190 | NO |
| W-R10 | NEW | UI-ONLY: settings footer under Orla | agent-worker line 195 | NO |
| W-R11 | NEW | UI-ONLY: Reset password placement | agent-worker line 200 | NO |
| W-R12 | NEW | UI-ONLY: language list | agent-worker line 205 | NO |
| W-R13 | NEW | UI-ONLY: My details values (status, job title) | agent-worker line 210 | NO |
| W-R14 | NEW | UI-ONLY: consent Withdraw flow | agent-worker line 215; `11` covers web only | NO |
| W-R15 | NEW | UI-ONLY: decided timestamp (marked to verify) | agent-worker line 220 | **YES** (unverified) |
| W-R16 | CAPTURE | Deep-link capture showed Home (active user redirected) | agent-worker line 225 | NO. Not a finding |
| W-R17 | CAPTURE | Calendar deep link showed Attendance | agent-worker line 230 | NO. Not a finding |
| W-R18 | NEW (dup APPLE-W1) | UI-ONLY + API-RESPONSE: upcoming shifts newest-first | agent-worker line 235; apple-reviewer-path row 5 | NO (see APPLE-W1) |
| W-R19 | NEW | UI-ONLY: rating tile copy | agent-worker line 240 | NO |
| W-R20 | NEW (dup W-006 / WSTAFF-11 / RM-A13 / MA-8, MA-24) | UI-ONLY: Orla button covers content on most screens | agent-worker line 245 | NO |
| W-R21 | NEW | UI-ONLY: attendance "Last 30 days" summary layout | agent-worker line 250 | NO |
| W-R22 | NEW | UI-ONLY: "Late 1" copy | agent-worker line 255 | NO |
| W-R23 | NEW | UI-ONLY: leaderboard rank copy | agent-worker line 260 | NO |
| W-R24 | KNOWN (by design) | UI-ONLY: colleagues' names and ratings on leaderboard. Allowed by `ADR-067`; `27` Step 5a asserts names allowed and contact fields refused. Owner question remains (⚖) | `27` lines 144-165; agent-worker line 265 | NO |
| W-R25 | NEW | UI-ONLY: "23 ratings" copy | agent-worker line 270 | NO |
| W-R26 | NEW | UI-ONLY: worker names on leaderboard (copy) | agent-worker line 275 | NO |
| W-R27 | NEW | UI-ONLY: marketplace role label untranslated | agent-worker line 280 | NO |
| W-R28 | NEW | UI-ONLY: marketplace card affordance | agent-worker line 285 | NO |
| W-R29 | NEW | UI-ONLY: marketplace offers a job overlapping the worker's own confirmed shift | agent-worker line 290 | **YES**: check overlap rule server-side |
| W-R30 | NEW | UI-ONLY: notification timestamps | agent-worker line 295 | NO |
| W-R31 | NEW | UI-ONLY: room colour for routine status | agent-worker line 300 | NO (low) |
| W-R32 | NEW | UI-ONLY: locked room tiles not accessible | agent-worker line 305 | NO |
| W-R33 | NEW | UI-ONLY: "UPCOMING SHIFTS" heading | agent-worker line 310 | NO (low) |
| W-R34 | NEW | UI-ONLY: Orla header differs | agent-worker line 315 | NO |
| W-R35 | NEW | UI-ONLY: Orla quick-reply chips | agent-worker line 320 | NO (low) |
| W-R36 | NEW | UI-ONLY: Orla microphone icon | agent-worker line 325 | NO (low) |

### App Store review risks

| ID | class | evidence | cite | needs-repro? |
|---|---|---|---|---|
| APPLE-1 | NEW | STATIC + UI-ONLY: no in-app account deletion (manager creates staff accounts). `20` covers admin delete only | agent-apple-static line 12; apple-reviewer-path row 7 | NO (confirm in App Store Connect) |
| APPLE-2 | NEW | STATIC + UI-ONLY: no in-app privacy policy link | agent-apple-static line 19; apple-reviewer-path row 7 | NO (confirm privacy URL in App Store Connect) |
| APPLE-3 | NEW (dup F-001) | STATIC + UI-ONLY | agent-apple-static line 25 | NO |
| APPLE-4 | NEW (documentation) | STATIC: App Review notes omit daily consent and onboarding gate | agent-apple-static line 33 | NO |
| APPLE-5 | NEW (unverified) | STATIC only: Orla must be described in store listing | findings-index line 117 | **YES**: check App Store Connect (outside the repo) |
| APPLE-6 | NEW | STATIC: location prompt names a missing "Verify Location" button | findings-index line 114 | NO |
| APPLE-8 | NEW | STATIC: manager app declares unused location keys | findings-index line 115 | NO |
| APPLE-13 | NEW | STATIC + UI-ONLY: app shows "Hotel CRM", review docs say "FHM" | findings-index line 116 | NO |
| APPLE-7 | NEW | STATIC: narrow camera and photo strings | findings-index line 118 | NO (low) |
| APPLE-9 | NEW | STATIC: generic unused plist keys | findings-index line 118 | NO (low) |
| APPLE-10 | NEW (unverified) | STATIC: empty privacy manifest data types | findings-index line 118 | **YES**: confirm against the built IPA (low) |
| APPLE-11 | NEW | STATIC: network hygiene | findings-index line 118 | NO (low) |
| APPLE-12 | NEW | STATIC: speech disclosure | findings-index line 118 | NO (low) |
| APPLE-14 | PASS | STATIC: versions consistent, ATS strict | findings-index line 119 | NO |
| APPLE-15 | PASS | STATIC: no private APIs, no background location | findings-index line 119 | NO |
| APPLE-W1 | NEW | UI-ONLY + API-RESPONSE: Home limit 5 on `day desc` shows the 5 furthest shifts; today's shift absent | apple-reviewer-path row 4-5, line 50; `assignments/service.ts:1585` | NO (screens and API body agree) |
| APPLE-K1 | NEW (security) | UI-ONLY: reinstalled app opens signed in as previous user (Keychain) | apple-reviewer-path line 51; write-ledger 2026-12-20T13:10Z; contradicts `11` line 54 | NO (confirm on device) |
| APPLE-L1 | NEW | UI-ONLY: 6-12 s blank launch screen | findings-index line 173 | **YES**: timing was judged by eye; measure it |
| APPLE-R1 | NEW | STATIC: reset on demo accounts emails a third-party domain | findings-index line 174; `17` line 111 covers reset path for real addresses | **YES**: reproduce with a stubbed mailer only. Never send a real email to verify (CLAUDE.md) |
| APPLE-16 | NEW | UI-ONLY: notification permission asked on login screen | findings-index line 175 | NO (low) |

### Test-suite hygiene

| ID | class | evidence | cite | needs-repro? |
|---|---|---|---|---|
| TEST-1 | NEW | No artifact cited. Reported from a local run that reads `backend/.env` and dumps config on failure | findings-index line 124 | **YES**: attach the run output and fix the logging |

### Manager app, wave 3 (manager, mgr12)

| ID | class | evidence | cite | needs-repro? |
|---|---|---|---|---|
| MA-1 | REFUTED | iOS back-to-app link, not an app header | findings-index line 176 | NO |
| MA-2 | NEW | UI-ONLY + STATIC: login strings hard-coded English (`login.tsx:57,62,75,86`) | findings-index line 134; shots/manager/12-login.png | NO |
| MA-3 | KNOWN | UI-ONLY: empty sign-in shows raw server text "Request body validation failed" (English under any UI language) | findings-index line 135; shots 13, 14; `25` Step 7 records transport-layer messages staying English (SIR-GLOB-022) as known, and asks whether the manager app inherited it. It did | NO (known; fix belongs with SIR-GLOB-022) |
| MA-6 | NEW | UI-ONLY: home hotel card has no hotel name; phone numbers unformatted | findings-index line 136 | NO |
| MA-11 | NEW (dup RM-A10) | UI-ONLY: payslip rows show raw cuid subtitles and REQUESTED/FULFILLED enums; count check passed | findings-index line 137; agent-manager-shots line 91 | NO (deterministic on screen). Confirm the payload has no name. `14` does not cover the list |
| MA-9 | NEW (dup RM-A2) | UI-ONLY: Open requests shows 6 (Analytics), 2 (Work requests), 0 (Home) | findings-index line 138 | **YES**: three screens use different queries; read the source of each count |
| MA-23 | NEW (dup RM-A11) | UI-ONLY: Orla quick chips are worker chips on the manager account | findings-index line 140 | NO |
| MA-27 | NEW (dup W-DOC) | UI-ONLY: ACTIVE manager told six documents missing | findings-index line 141; agent-manager-shots line 123 | **YES** (see W-DOC) |
| MA-BC-1 | NEW | API-RESPONSE + UI: broadcast raised with `eligible_count` 0 and no warning | findings-index line 142; write-ledger 2026-12-20T12:57Z; `28` Step 4 covers placements not broadcasts | **YES**: confirm the broadcast can be published with zero eligible in the database |
| MA-BC-2 | NEW | STATIC (`requests/new-broadcast.tsx:89`) + UI toast says "Updated" | findings-index line 143 | NO (low) |
| MA-ORLA-1 | NEW (dup WM-1) | UI-ONLY: chat transcript, schedule answer wrong, answered in English to a German question | findings-index line 144 | **YES** (see WM-1) |
| HK-2 | NEW (product decision) | API-RESPONSE: room started and finished 2 s apart credited full ideal time (`actual_minutes` 1 vs ideal 35) | findings-index line 145; `30` has no too-fast rule | NO (policy decision needed; behaviour reproduced) |
| SEED-1 | SEED-ARTIFACT | seed workers have no skill tags, so skill broadcasts have 0 eligible | findings-index line 146 | NO |

### Manager app, wave 4a (regional manager, rm2)

| ID | class | evidence | cite | needs-repro? |
|---|---|---|---|---|
| RM-A1 (CAL-1) | NEW | API-RESPONSE + UI-ONLY: calendar month grid loads `per_page` 100, never pages; API total 521, page 1 has no rows for today; screen says "Nothing scheduled" | findings-index line 161; `mobile/shared/src/lib/api.ts:756-759`; `24` Step 1 does not test paging | NO (UI and API agree; add a paging test with the fix) |
| RM-A2 (dup MA-9) | NEW | UI-ONLY | findings-index line 162 | **YES** (see MA-9) |
| RM-A10 (dup MA-11) | NEW | UI-ONLY | findings-index line 163 | NO |
| RM-A3 | NEW | UI-ONLY: "Hotel groups" chip and "Scope: All" unexplained | findings-index line 164 | NO (low) |
| RM-A4 | NEW (verify) | UI-ONLY: two "Choose a hotel" controls on room board | findings-index line 165 | **YES** (marked verify) |
| RM-A13 (dup W-R20) | NEW | UI-ONLY: Orla button covers content on 9 RM screens | findings-index line 166 | NO |

### Summary of counts

Counts are per index ID (143 IDs in the table, each listed once). Fifteen IDs are marked as duplicates of another row (for example W-R1 = W-DOC, MA-27 = W-DOC, RM-A2 = MA-9). Duplicates are kept in the table so every index ID is classified, and they are excluded from the unique counts below.

| Class | Unique (128 non-duplicate IDs) | Including duplicates (143) |
|---|---|---|
| NEW | 111 | 126 |
| KNOWN | 2 (W-R24, MA-3) | 2 |
| REGRESSION (candidate) | 1 (WSTAFF-6) | 1 |
| REFUTED | 7 | 7 |
| SEED-ARTIFACT | 3 (RM-LB-1, CK-GAP, SEED-1) | 3 |
| PASS (not a defect) | 2 (APPLE-14, APPLE-15) | 2 |
| CAPTURE (not a defect) | 2 (W-R16, W-R17) | 2 |

- **Needs a reproduction before fixing:** 37 table rows carry YES. The high-ranked ones are reproduction items 1-10 in the reproduction list above; items 11-23 are medium, low or process items.
- **High-ranked findings whose only evidence is an API response:** SEC-1 (a 409 read as authorisation passing), SEC-2 and SEC-3. These are the first to reproduce.
- **High-ranked findings whose only evidence is a screenshot:** W-DOC, W-R1, MA-27 and W-R2. Each needs the underlying data read before a fix.
- **High-ranked and only static:** none. APPLE-1 and APPLE-2 are static plus on-screen, and are marked for confirmation in App Store Connect.
- **Known-gap overlap:** several NEW items sit inside areas the suite lists as untested (worker and checker apps, `08` §2 lines 61-63; the consent notice text, `13` pass criteria; push, `25` Step 10). Those areas explain why the findings were not caught, not whether they are defects.

## Needs a reproduction before fixing

Ordered by severity, then by how far the evidence is from a database read.

1. **SEC-2** (high, API-RESPONSE): PATCH `/employees/:id` returns special-category keys to managers and RMs. Reproduce with a populated record. Read the values back from Postgres.
2. **SEC-1** (high, API-RESPONSE): RM changes a manager's email. Only a 409 was observed. Reproduce with a non-clashing address on a local stack, and read `User.email` back. Confirm that a password reset then succeeds for the changed address.
3. **SEC-3** (high, API-RESPONSE): checker reads another group's blocklist. Seed a non-empty list and read the reasons. The gate failure alone is confirmed.
4. **WM-11** (high, UI-ONLY + API): the group-grain read is by design (SR-10). Decide the intended rule, then test the sibling-hotel *write* (deactivate).
5. **WM-1 / MA-ORLA-1** (high, UI-ONLY transcript): "who is working today?". Check the tool output for dates and cancelled rows, not just the model's prose.
6. **CK-3** (high, UI-ONLY transcript): Orla "no room list yet" while the board shows workers in progress.
7. **CK-2** (high, UI-ONLY, unverified): worker card tap on the checker's select-worker screen. Confirm by hand before assigning.
8. **W-DOC / W-R1 / MA-27** (high, UI-ONLY screenshot): ACTIVE account told documents are missing. Read the API `missing_categories` and the status from the database.
9. **W-R2** (high, UI-ONLY): "No Active Contract" on an ACTIVE employee. Read the contract row. The approval gate requires an ACTIVE contract, so this may be seed-made.
10. **WSTAFF-6** (REGRESSION candidate, UI-ONLY): upload instruction on an ACTIVE worker's `/onboarding`. Check which string the `08` §1 item 3 fix covered.
11. **WSTAFF-9** (medium, UI-ONLY): rating above 100. Read `WorkerOverallRating` from the database. Note that the 0% completion may be a seed artifact.
12. **APPLE-L1** (medium, UI-ONLY): launch time was judged by eye. Measure it on a cold start.
13. **APPLE-5** (medium, STATIC only): the store listing must be checked in App Store Connect, which is outside the repository.
14. **APPLE-R1** (medium, STATIC): reproduce with a stubbed mailer only. Do not send a real email to verify, per CLAUDE.md.
15. **MA-9 / RM-A2** (medium, UI-ONLY): three screens disagree on the open-request count. Read the source query for each.
16. **MA-BC-1** (medium, API + UI): a broadcast with zero eligible workers publishes with no warning. Confirm the database state.
17. **WM-2** (medium, UI-ONLY): copy-from-previous-day status. Read `RoomDay.status` for the copied rows.
18. **WM-13** (medium, UI-ONLY): start shift on a future-dated shift. Confirm the server accepts it.
19. **W-R29** (medium, UI-ONLY): marketplace overlap. Check the overlap rule server-side.
20. **TEST-1** (medium): attach the run output. The claim that the test dumps keys is not evidenced in the index.
21. **TD-1** (process): confirm that S3 objects survive teardown under the seeded assignment ids.
22. **CK-6** (low, API + STATIC): the checker screen's label for score 70 to 79 with NEEDS_REWORK.
23. Low and UI-only items marked YES above (W-006, W-R15, RM-A4, WM-16, WSTAFF-12, WSTAFF-13, RM-ORLA-1, RM-UI-1, APPLE-10).

## Owner decisions still open (⚖)

- SEC-1: may an RM change a manager's sign-in email? The security review recommends guarding on target role, as `updateUser` does.
- SR-3 and SR-16: should a checker see any blocklist data, or any worker name and rating outside their group? The code comment says no.
- API-1 and SR-8: may a checker list hotels outside their group?
- WM-10 and SR-9: which parts of `billing_info` may a non-admin read?
- WM-11 and SR-10: is the group-wide staff view intended, and is the sibling-hotel write intended?
- HK-2: should a finish seconds after a start be flagged or refused?
- RM-UI-1 and SR-14: should Deactivate be offered on ACTIVE users?
- W-R24: colleagues' names on the leaderboard. `ADR-067` already permits names within the group (`27` Step 5a), so this is a confirmation, not a new defect.

## Scenario updates (add a step or pass criterion; not applied here)

| Scenario file | What to add, from this run |
|---|---|
| `03-authorization-isolation.md` | Role-matrix rows: checker other-group `GET /employees/hotels/:id/blocklist` → 403 (SEC-3); worker `GET /retention/eligibility` → 403 (SEC-4); RM `PUT /users/:manager/email` → 403 with email read back from Postgres (SEC-1); checker `GET /crm/hotels` cross-group (API-1, decision pending). |
| `02-manager-rm-onboarding.md` | Step: RM who created a worker keeps role-change rights after that worker moves to another group (SEC-5, `users/service.ts:1084`). |
| `25-manager-app-people-and-platform.md` | Step 5: `PATCH /employees/:id` response for manager and RM must contain no `konfession`, `disability_status` or `personal_data` (SEC-2). Reword "no employment-record field edit exists", because the PATCH route exists. Step 7: the login screen must render in de, fr, uk, ar, ur (MA-2). Its hard-coded English is a failure of the existing pass criterion, not a new one. Record MA-3 as KNOWN (SIR-GLOB-022). |
| `26-manager-app-dto-contracts-and-history.md` | Step 8: add checker and worker reads of the blocklist (403) and a data-layer read of a non-empty reason (SR-3). Lines 296-302: the cited gap is not in `08`. Either add it to `08` §1 with HTTP status or fix the pointer. |
| `27-manager-app-hr-analytics-and-leaderboards.md` | Step 4: add `GET /quality/leaderboard/by-hotel/:other_group_hotel` as a checker, expecting 403 (SR-16). Step 5: add the same check for worker. Pass line: colleagues' names in own group are permitted by ADR-067 (W-R24). |
| `24-manager-app-rota-and-operations.md` | Step 1: month grid must page. With more than 100 placements in the six-week window, today's rows must appear (CAL-1 / RM-A1). Step 6: a start on a future-dated shift must be refused (WM-13). |
| `28-manager-app-creation-and-dispatch-lifecycle.md` | New step: a broadcast with zero eligible workers warns or refuses before publish (MA-BC-1). Toast on publish says "published", not "updated" (MA-BC-2). |
| `22-orla-rota-and-everyday-tools.md` | Read-answer cases, in English and German: "who is working today?" lists only today's Berlin-date, non-cancelled shifts with a count (WM-1, MA-ORLA-1, WSTAFF-12). An RM with several hotels gets a count across hotels, or one clear question (RM-ORLA-1). Add cases to `backend/scripts/chatbot-routing-check.ts` after any description change (owner rule, 2026-12-14). |
| `29-room-board-cutover.md` | Header status (line 12): partly run on production 2026-12-20 (setup, occupancy, checker verification, rework, Orla room answer). Add: copy-from-previous-day copies no CLEAN status (WM-2); Start refused on a future-dated shift (WM-13); "which rooms can I check?" must not say there is no room list (CK-3). |
| `30-room-assignment-ideal-time-earned.md` | Header status (line 14): partly exercised 2026-12-20 on production. Step 10 (copy): copied rows are not CLEAN, and only the assigned cleaner's rooms are copied (WM-2). Steps 4-5: start on a not-yet-started shift is refused (HK-1, parity with finish). Add the HK-2 rule once the owner decides. |
| `18-worker-room-log-and-room-first-check.md` | Step 2: starting a room before the shift has started is refused, as finishing already is (HK-1). |
| `12-checker-photo-evidence-and-rework.md` | Pass criterion: a score of 70 to 79 with NEEDS_REWORK must not show "Passed" on the checker screen (CK-6). |
| `14-payslip-requests.md` | Step 6 (UI, not run): list rows show the employee's name and a localised status, not a cuid or enum (MA-11, RM-A10). |
| `11-daily-consent-gate.md` | Step 9 checks only the `language` code. Add: the returned notice text is in that language (WSTAFF-2, W-002, CK-5). Add: no bracketed placeholders in the notice body (F-001, APPLE-3). Line 54: "recoverable only by reinstalling" is contradicted by APPLE-K1, so rewrite it. Step 10: add mobile apps; Grant must land on home (W-003). |
| `13-language-and-rtl.md` | Pass criteria: Settings fully translated in DE and AR (WSTAFF-10). Date and time format per locale (WSTAFF-8, W-R3, WM-4). Orla button not covering settings in RTL (WSTAFF-11). |
| `07-frontend-ui-playwright.md` | Step 8: direct-URL refusal for every role across every sidebar-hidden route (worker `/hotels`, `/requests`, `/payslips`, `/inspections`, `/archive`, `/analytics`; RM and manager `/inspections`, `/rooms`). Covers WSTAFF-3, WSTAFF-4, WSTAFF-7, WSTAFF-14, WM-14, RM-NAV-1. Add: checker History → Details (WSTAFF-5); worker "View payslips" leads to a page (WSTAFF-15); no failing background calls (WSTAFF-16). |
| `06-edge-cases-ambiguity.md` | §A: RM Deactivate on an ACTIVE user, pending the owner decision (RM-UI-1). §H: link WSTAFF-6, the stale onboarding copy for ACTIVE workers, to `08` §1 item 3. |
| `04-document-upload-s3.md` | Step: after activation, the Documents screen's missing list matches the API `missing_categories` for that account (W-DOC, W-R1, MA-27). |
| `01-onboarding-happy-path.md` | Final step: the worker's HR screen shows the ACTIVE contract read back from the database (W-R2). |
| `23-manager-app-auth-and-capability-gating.md` | Step 1: after uninstall and reinstall, the app shows sign-in, not the previous session (APPLE-K1). Empty sign-in shows a client message, not raw server text (MA-3, recorded as KNOWN). |
| `17-email-delivery.md` | Demo and App Review accounts must not send password reset to a third-party domain (APPLE-R1). Verify with a stubbed mailer only. |
| `20-archive-delete-scope-vacating.md` | Users status filter: an inactive user's label matches the status (WM-6). Note as "Knowingly untested": in-app self-service account deletion does not exist (APPLE-1). |
| `00-environment-setup.md` | Add a production-run section: tenant tag, the untracked seed and teardown scripts, and the fact that the run wrote to production. Teardown must delete S3 objects (TD-1). Test output must not dump configuration (TEST-1). |
| `08-known-gaps-and-next.md` | §1: add the NEW items with reproductions (the table above). Reopen WSTAFF-6 under item 3 as a candidate regression. Add the web hotel-group and hotel-detail "Failed to load" family, with HTTP status, so that `26` line 296 has a real entry. §3: note that worker and checker apps have no numbered scenario. §5: note the production-run caveat. |

## New scenario files warranted (not written)

1. **Worker app, device-led** (`31-worker-app-shifts-documents-and-consent.md`). The worker and checker apps have no numbered scenario (`08` §2 lines 61-63). This run found APPLE-W1 (Home shows the five furthest shifts), W-DOC and W-R2 (status against documents and contract), W-003 (Grant lands on consent), W-006 (sign-out under the fold), W-R29 (overlap), and APPLE-K1 (session survives reinstall).
2. **Checker app and web checker** (`32-checker-app-inspection-and-scope.md`). CK-1, CK-2 (tap), CK-5 (German text under English UI), CK-6 (label), WSTAFF-5 (History Details 403), and the checker's cross-group reads (SR-3, SR-16, API-1) all sit with the checker role, which the suite does not walk.
3. **Route-level "hidden is not refused"** (`33-hidden-routes-refused-by-role.md`). Generated from the sidebar config and the route gates, for every role, on both web and API. This is the T2 class: about nine items (WSTAFF-3, WSTAFF-4, WSTAFF-7, WSTAFF-14, WM-14, RM-NAV-1, WSTAFF-15, API-1, SEC-4). Scenario `07` Step 8 tests one route. A matrix turns it into a repeatable check.
4. **Response field allowlist by role** (`34-response-field-allowlist.md`). Four instances of the response-leak class: SEC-2, WM-10 and MA-20 (billing and vacancy fields), SEC-3 and SR-16. `08` §6 records the same class for `password_hash` three times. A per-role field allowlist test would catch the next one.
5. **Orla read answers** (`35-orla-read-answers.md`). `21` and `22` check actions and writes, not answer correctness. WM-1, MA-ORLA-1, WSTAFF-12, RM-ORLA-1 and CK-3 are all read answers that failed. Keep to the owner's rule: extend existing tools first.
6. **Store-facing readiness checklist** (`36-app-store-readiness-checklist.md`). A sign-off checklist, not a behaviour test. APPLE-1 to APPLE-13, the privacy URL, App Review notes and the store listing (APPLE-5) are not covered by any device or API check. It must be run against the built IPA and App Store Connect.

Not warranted as new files: calendar paging (CAL-1), broadcast reach (MA-BC-1) and marketplace overlap (W-R29). Each belongs as a step in `24`, `28` or the worker scenario above.


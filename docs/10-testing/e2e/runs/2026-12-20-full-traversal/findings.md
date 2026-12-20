# Full traversal 2026-12-20: confirmed findings, ranked

Environment: **production** (deepcleaninghub.de), seeded demo tenant `demo-20261220` (100 fictional people, 4 groups, 9 hotels), plus the App Review demo accounts. Apps are 1.0.5 (6) on the iOS simulator; web runs in headless Chromium.
Every production write is in `write-ledger.md`. Zero email paths were exercised.

**Evidence labels** (from review-qa.md):
- **API**: read back through the API after the action.
- **RESP**: the response body itself is the defect (for example, a leaked field).
- **UI**: screenshot.
- **STATIC**: code reading.

No finding was verified by a direct database query. Where this run says "data layer", it means an API read-back.
**Repro?** = the evidence is too thin to fix from; reproduce first.

Sources: `findings-index.md` (every ID), `review-security.md`, `review-consistency.md`, `review-backend-rootcause.md`, `review-mobile-rootcause.md`, `review-qa.md`, `web-vs-app.md`, `apple-reviewer-path.md`.

## A. App Review blockers (fix before resubmitting)
| ID | Finding | Evidence | Root cause / fix pointer |
|---|---|---|---|
| APPLE-3 / F-001 | The consent notice shown to every role at sign-in has bracketed placeholders and is German for all languages | UI + STATIC | consent/service.ts:47,63,127-128. DPO text, then a structured notice, then the screen redesign (owner request) |
| APPLE-2 | No in-app privacy-policy link in any app | UI (w14) + STATIC | Settings/Profile entry in all three; URL from the owner |
| APPLE-1 | No in-app account deletion; the manager app creates accounts, so 5.1.1(v) applies | UI + STATIC | No self-service erasure endpoint exists; minimum is a request-deletion flow |
| APPLE-W1 | Worker Home/Schedule hide today's shift (newest-booked first; Home capped at 5) | UI + API (53 shifts) | assignments/service.ts:483 `confirmed_at desc`; index.tsx:65 `limit: 5`. Opt-in `order=asc&from=today` plus client |
| APPLE-L1 | 6–12 s blank white launch (checker, manager) | UI (timed shots) | Splash held on `auth.me()` with no timeout; measure on device |
| APPLE-4 | Review notes don't explain the daily consent gate, the onboarding gate or login-only accounts | STATIC | APP_REVIEW_SUBMISSION.md |
| APPLE-13 | Name inconsistency: "Hotel CRM" in the apps vs "FHM" in the store and docs | UI | Owner decision (name) |

## B. Security and privacy
| ID | Sev | Finding | Evidence | Fix pointer |
|---|---|---|---|---|
| SEC-2 | high | PATCH /employees/:id returns konfession, disability_status and personal_data to a manager | RESP (live, DEMO-20261220-0107) | employee-management/service.ts:310 → `toGeneralProfile` |
| SEC-3 / SR-3 | high | Worker (bug) and checker (policy) can read the hotel blocklist | RESP; Repro? | routes.ts:161-166 requireRole |
| SR-16 | medium | A Süd checker gets Nord rows from /quality/leaderboard/by-hotel/<Nord id> (the analytics twin returns 403) | RESP (live) | quality/service.ts:2246 ignores the actor's group |
| APPLE-K1 | medium | Session survives app deletion (Keychain); a reinstall opens as the previous user | UI (w01, w02) | Install marker via expo-file-system; forces one sign-in at rollout |
| SR-9 / MA-20 | medium | Managers receive hotel-group `billing_info` | RESP (live) | crm/service.ts:611,655 default-deny strip; owner decides who may see it |
| API-1 / SR-8 | medium | Checker sees 13 hotels across 6 groups | RESP | Policy: narrow the DTO or scope by group (shared root: permissions.ts:183 checker bypass) |
| WM-11 / SR-10 | medium | Manager reaches sibling-hotel staff in the same group (read, and writes via users/service.ts:605) | STATIC; Repro? | Group-grain by design (lib/scope.ts:122-139). Policy |
| SEC-1 / SR-1 | medium | RM can change a manager's email; the updateUser path forbids it | RESP (a 409 only); **Repro?** | users/service.ts:704-720 vs :603. Policy |
| APPLE-R1 | medium | Reset/forgot password on App Review demo accounts emails demo.com (third party) | STATIC | `EMAIL_SUPPRESSED_DOMAINS` checked in outbox-transport.ts:127-190 |
| TEST-1 | medium | A failing chatbot schema test prints the whole env (real keys) to the log | Local run | Test-only fix; owner decides on rotating CHATBOT_CONFIRM_TOKEN_SECRET |
| SEC-4 | low | (see review-security.md) | | |

## C. High-impact bugs
| ID | Finding | Evidence | Fix pointer |
|---|---|---|---|
| CAL-1 (RM-A1) | Manager-app Calendar shows "Nothing scheduled" whenever the six-week grid has more than 100 placements. rm2: 521 entries, only page 1 read, today missing | API (pagination total 521) + UI | shared/api.ts:756-759, calendar.tsx:137 → loop pages |
| WM-1 / MA-ORLA-1 / CK-3 | Orla "who is working today?" lists a week+ of shifts newest first, cancelled shifts included; a German question gets an English answer | API transcript | router-l0.ts:56-69 static `{}` args; compress() hard-codes English (self-service.tools.ts:1082-1111) |
| W-DOC / W-R1 / MA-27 | ACTIVE staff (worker, manager) told six documents are missing | UI; **Repro?** | (see review-mobile/backend) |
| W-R2 | Active employee sees "No Active Contract" | UI; **Repro?** | |
| MA-11 / RM-A10 | Payslip requests show raw ids and REQUESTED/FULFILLED, with no employee name | UI | payslips.tsx:80,83; server adds worker_name; status keys in all four catalogues |
| WM-2 | Copy-from-previous-day copies the Clean status | UI (web) | |
| WM-13 | Start shift enabled for a future shift | UI (web) | |

## D. Medium
- **MA-9 / RM-A2:** "Open requests" has three definitions (Home 0, Analytics 6, list 2). Pick one (analytics/service.ts:432-440; dashboard.ts:240-252; requests.tsx:56-62).
- **MA-BC-1:** a broadcast can reach 0 workers with no warning. Return `eligible_count` on create (job-requests/service.ts:673) and warn in the app and on the web.
- **MA-3:** raw "Request body validation failed" on empty manager login, and the error stays after typing (KNOWN: SIR-GLOB-022). **MA-2:** manager login hard-coded English.
- **MA-23 / RM-A11:** worker Orla chips offered to managers and RMs (router-l0.ts:481-488).
- **MA-6:** Home hotel card has no hotel name when collapsed. **RM-A13 / W-R20:** Orla button covers content.
- **WSTAFF-5:** checker History details is a dead end. **W-003:** Grant lands on the consent management screen. **W-006:** Sign Out takes 3 taps and sits under Orla. **W-R9:** screens with no back link.
- **W-R3 / CR-1:** about 16 date formats, and times shown in the device timezone (consent "Decided"). Owner decides the display timezone.
- **CR-13:** two "Export my data" cards for different exports. **UI-1:** the Sign In button looks disabled.
- **WSTAFF-6 (candidate regression):** an ACTIVE worker's /onboarding still shows the upload instruction; 08 §1 item 3 was marked fixed.
- **web-vs-app gates:** the web exposes /hotels and /requests to workers and /rooms to checkers by URL; Deactivate is shown on ACTIVE users.

## E. Low
APPLE-16 (notification prompt before sign-in), APPLE-6/7/8/9/10/11/12 (purpose strings and plist keys), HK-1 (room start lacks the future-time guard), HK-2 (a 2-second clean is credited full ideal minutes; policy), CK-6 (score label vs rework outcome), MA-BC-2 (toast "Updated" → requests.published), RM-A3, RM-A4, W-R29, the remaining copy items in review-consistency.md.

## Refuted or not a defect
MASS-1, IDOR, W-013, CK-NOTE, Q-1, F-002. **MA-1 and CK-4**: the "◀ Hotel CRM …" label is iOS's back-to-previous-app link. Worker marketplace being group-wide is by design (roster-scope.ts:68). `workerapp://calendar` is a hidden tab by design. Seed artifacts: RM-LB-1, CK-GAP, SEED-1.

## Passed (API read-back)
- Room board states.
- Room start/finish after the backdate fix.
- Broadcast raise → eligibility → accept → FILLED 1/1 with an assignment; a second accept refused 409.
- Inspection photo required server-side; rework needs notes server-side.
- Complete → CLEAN; rework → UNCLEAN plus a rework assignment on the worker's board.
- Scope: mgr12 sees 1 hotel and rm2 sees exactly 3 Süd hotels across every manager-app screen.
- Orla's room-board answer is correct.
- Leaderboard values after the aggregate refresh.
- Zero email outbox rows from the seed.

## Not exercised (and why)
- Anything that sends email: create/invite user, forgot/reset password, payslip fulfil.
- Today's check-in with location as the App Review worker.
- Checker camera prompt on the device.
- A physical device (launch timings are from the simulator).
- Enhancement rating (never enabled).

# Phase 3: security review (security-reviewer, Haiku; code-verified, read-only), 2026-12-20

Condensed by the orchestrator from the reviewer's report. Each item was re-checked against code at the cited lines. The live facts come from findings-raw.md and agent-api-probe.md.

| SR | Orig | Agent sev → reviewed | Verdict | Type | Fix (file · change) | Regression test (fails today) |
|---|---|---|---|---|---|---|
| SR-1 | SEC-1 | high → **medium** (high if RM untrusted) | AGREE mechanism | Bug + decision | users/service.ts updateUserEmail ~L705: non-admin may not change MANAGER/RM targets (match updateUser L601-611) | users-email-change.db.test.ts: RM → manager email = 403, DB unchanged |
| SR-2 | SEC-2 | high → **high** | AGREE | Bug | employee-management/service.ts:310 `return toGeneralProfile(updated)` | employee-update-general-profile.db.test.ts: fixture konfession/disability non-null, response lacks both keys |
| SR-3 | SEC-3 | high → **high** | AGREE (contradicts BlocklistReadGate intent; client-only protection) | Bug | employee-management/routes.ts:161-166 add requireRole(admin,manager,RM); no worker/checker client calls it | employee-blocklist-read.db.test.ts + route-role-matrix row: worker 403, checker other-group 403, manager 200 |
| SR-4 | SEC-4 | low | AGREE | Bug (minor) | retention/routes.ts:19 requireRole(admin[,manager,RM]) | retention-eligibility-authz.db.test.ts: worker 403 |
| SR-5 | SEC-5 | low | AGREE | Bug (minor) | users/service.ts updateUserRole ~L1078: creator escape only before group assignment | users-role-change-scope.db.test.ts |
| SR-6 | SEC-6 | low/info | AGREE | Doc drift | fix comments users/routes.ts:101-103; crm/routes.ts:42,44 inert | route-role-matrix records admin+RM for PUT /users/:id/role |
| SR-7 | SEC-7 | low | AGREE (partly verified) | Hygiene | hr/routes.ts L183, L199 validateBody(zod) | malformed start_date → 422 not 500 |
| SR-8 | API-1 | medium | AGREE | **Decision** | crm/service.ts listHotels/getHotel: narrow DTO for cross-group rows, or group-scope checkers | crm-hotels-checker-scope.db.test.ts |
| SR-9 | WM-10 | medium | AGREE (prod billing content unknown) | Bug (default-deny) + decision | crm/service.ts getHotelGroup L633-655, listHotelGroups L571-620: strip billing_info for non-admin | crm-hotel-group-billing.db.test.ts |
| SR-10 | WM-11 | high (pending decision) | PARTIAL: reads by design (lib/scope.ts:122-139 group-grain); sibling-hotel WRITES (deactivate) unconfirmed live | **Decision** | if hotel-grain writes: hotel-level variant of isWorkerInGroupScope for write callers | users-scope-hotel-grain.db.test.ts |
| SR-11/15 | WM-14, RM-NAV-1 | medium → **low** | PARTIAL: UI drift, data scoped | Product | one allow-list constant for nav and page | frontend test: page allow-list == sidebar |
| SR-12 | WSTAFF-3 | medium → **low** | PARTIAL: in-group only | Product (field minimisation) | narrow worker/checker DTO in crm listHotels | shared with SR-8 |
| SR-13 | WSTAFF-4 | medium → **low** | PARTIAL: scoped correctly; the worker app needs GET /work-requests | Product: **do not gate** | none required | — |
| SR-14 | RM-UI-1 | medium → **low** | **DISAGREE** on premise: state machine allows ACTIVE→DEACTIVATED; UI matches server | Product question | if PENDING-only: employee-management/service.ts:1233 | — |
| SR-16 | **new** | **medium** | ✔ **CONFIRMED live** (orchestrator): Süd checker GET /quality/leaderboard/by-hotel/<Alsterhof> → 200 with Nord rows; /analytics/leaderboard/by-hotel → 403 | Bug (its own comment says checkers see only their group) | quality/service.ts getLeaderboard ~L2246: intersect the hotel's group with the actor's group for worker/checker | quality-leaderboard-by-hotel-scope.db.test.ts |
| SR-17 | **new** | low | Operational | Hardening | teardown should REFUSE when nulledOutsideSeed>0; require a snapshot id for prod; rotate the demo hash after use; commit the scripts | extend prod-demo-seed.db.test.ts |

**Shared root cause:** `middleware/permissions.ts:183`, the checker bypass in checkHotelAccess, drives SR-3, SR-8 and SR-16. Any future route that relies on checkHotelAccess for worker-visible data inherits the same gap.
**Scan results:** raw-record leaks: only updateEmployee (exportEmployeeData is admin-only, by design). password_hash: no leak (explicit selects). requireRole missing RM: none beyond the inert crm lines. personal_data reaches group managers by design; check what it contains.
**Not reviewed:** attendance, assignments list/detail, geo listCheckins, quality no-gate routes (/checks/:id, /rework-assignments/:id/check).
**Gate recommendation:** fix SR-2 and SR-3 first (small, server-only, tests fail today).

## Owner decisions
1. SR-1: may an RM change a manager's sign-in email? (a) keep, with notification · (b) admin-only for MANAGER/RM targets · (c) RM with admin confirmation
2. SR-3: should checkers see any blocklist data (e.g. count only)?
3. SR-8: checkers: full hotel directory with addresses, narrow DTO, or own group only?
4. SR-9: who sees group billing_info: admin only, RM only, or all group managers?
5. SR-10: may a hotel-scoped manager read / deactivate staff at sibling hotels in the group? (a) reads and writes (now) · (b) reads only · (c) neither
6. SR-14: may a manager pause an ACTIVE worker, or only PENDING ones?
7. SR-16: should checkers see worker names and ratings for other groups? (the code comment says no)

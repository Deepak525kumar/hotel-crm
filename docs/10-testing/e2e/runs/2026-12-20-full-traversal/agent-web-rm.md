# Web, Regional Manager traversal (agent web-rm), 2026-12-20

Scope: https://deepcleaninghub.de as rm2 (Demo Süd: Isartor, Englischer Garten, Fuggerstadt). rm3 (Demo West) used for isolation only. Headless Playwright (scratch copy in `/private/tmp/claude-501/s/125770755489/scratchpad/pw-web-rm/`). Screenshots in `shots/web-rm/`. No admin account used. No user created, no email sent, no payslip fulfilled, no save clicked.

Note: the brief says frontend has Playwright 1.62. It does not (no `node_modules/playwright` there), so a Playwright 1.62.1 install was made in the scratch folder.

## 1. Coverage

| Screen | Status |
|---|---|
| /dashboard | visited (per-hotel scheduled / checked-in / not-yet-in shown) |
| /users (list, role and status filters, search, pagination) | visited; filter Worker checked |
| /users/[id] (Noah Entwurf, Luis Fiktiv) | visited |
| /users/[id]/edit | visited (view only, Save not clicked) |
| /users/new | visited, view only; RM may only create Manager accounts. Not submitted: sends email |
| /hotels | visited |
| /hotels/[id] x3 (Englischer Garten, Fuggerstadt, Isartor) | visited |
| /hotels/new, /hotels/[id]/edit | visited: refused ("Only admins can create / edit hotels") |
| /hotel-groups | visited (own group only) |
| /hotel-groups/[id] (Süd), /org-chart | visited (org chart: 3 hotels, 35 employees) |
| /hotel-groups/new, /[id]/edit | visited: refused ("Only admins ...") |
| /assignments (all 3 hotels) | visited |
| /assignments/[id] | not reached (list rows are not plain links; regex found none) |
| /assignments/calendar-entries, /new | not reached |
| /calendar (Week, all 3 hotels; Add entry dialog opened, not saved) | visited; Day and Month not switched |
| /attendance (all 3 hotels) | visited |
| /attendance/[id] | visited (button list only: Review attendance; not clicked) |
| /housekeeping, Board and Room setup, each hotel | visited; Save not clicked |
| /requests (12 work requests) | visited; /requests/[id] (checker, Fuggerstadt) visited; Cancel not clicked |
| /requests/new | visited, view only |
| /requests/broadcasts (Job requests) | visited: empty |
| /requests/broadcasts/new | visited, view only; not raised |
| /requests/broadcasts/[id] | not reached (no broadcasts exist) |
| /payslips | visited (list only; Mark fulfilled not clicked) |
| /analytics (All hotels plus each hotel) | visited |
| /leaderboard (All hotels) | visited |
| /onboarding/review-queue | visited: empty (edge-pending is in Nord, so out of scope for rm2) |
| /onboarding (own) | visited |
| /notifications | visited: empty |
| /profile | visited (Edit profile, Reset password, Withdraw, Request export not clicked) |
| /settings | visited (Export my data not clicked) |
| /assistant (Orla) | visited; 2 questions asked (see Writes) |
| /inspections (History) | visited. Not in RM sidebar, but reachable by URL (see RM-NAV-1) |
| /rooms | visited. Worker-only nav item, but reachable by URL (see RM-NAV-1) |
| /archive | visited: refused ("Only admins can view the archive.") |
| Isolation: rm3 group, org chart, 2 hotels, user, user edit, attendance, assignment, request | attempted (all refused, see section 5) |

## 2. Element map (condensed)

- **Sidebar (RM):** Dashboard, My Onboarding, Review Queue, Job requests, Assignments, Calendar plan, Attendance, Payslip Requests, Hotels, Hotel groups, Users, Room board, Analytics, Leaderboard, Settings. Plus the header bell, Log out, and Orla.
- **Dashboard:** per-hotel tiles (Englischer Garten: scheduled 10, checked in 5, not yet in 5; Fuggerstadt 10 / 4 / 6; Isartor 11 / 7 / ...). Three "Mark fulfilled" payslip buttons (not clicked).
- **Users:** "New user" (opens the form, RM role locked to Manager), search, role and status selects, Previous / Next. Detail: Edit, Change, Deactivate (temporary pause), Create contract, New request. Shown on an Active user (see RM-UI-1).
- **Hotels:** list with filters. Detail shows Address, Timezone, Group, Manager, Geofence ("Not set"), rooms logged today, plus "Add to blocklist" (same as manager, see parity).
- **Hotel groups:** own group only. "Org chart" button.
- **Assignments:** status select, hotel select (All / 3 hotels), Previous / Next.
- **Calendar:** Day / Week / Month, Prev / Today / Next, hotel select, per-day "Add calendar entry" and "Mark a worker absent" buttons. Add dialog did not visibly open on click (not verified, low).
- **Attendance:** filter chips (All, Today, Last 7 days, This month, Still checked in), status and hotel selects.
- **Room board:** hotel select (required; "Choose a hotel"). Day Board ("Who is cleaning what") and Room setup (room grid, Select rooms, Same rooms as the day before, Copy from previous day, Save occupancy).
- **Requests:** status filter, hotel filter, "New request". Detail: Cancel.
- **Job requests:** "New job request" (Worker / Checker, skills). List empty.
- **Payslips:** status filter, View (goes to the user page), Mark fulfilled (not clicked).
- **Analytics:** hotel select; KPI tiles; breakdowns.
- **Leaderboard:** hotel select; table (#, Worker, Completed, Total, Avg rating, Tier). See RM-LB-1.
- **Profile:** Edit profile, Reset password (sends email, not exercised), Withdraw, Request export (not exercised).
- **Settings:** Export my data (not exercised).
- **Orla:** chips (Who's on today, Who has clocked in, Who's off, My payslips, ...), free text input, History, Copy, New chat.

## 3. Findings

**RM-LB-1** · /leaderboard · worker table · high · bug
- Repro: log in as rm2, open Leaderboard with All hotels.
- Expected: COMPLETED / TOTAL / AVG RATING reflect the same data as Analytics (510 completed, 441 ratings, average 86.00 across the 3 hotels). TIER is filled.
- Actual: all 31 Süd workers show COMPLETED 0, TOTAL 0, AVG RATING 0.00, and TIER is blank.
- Scope check: rm2 shows 31 rows and rm3 shows 21, with no shared rows, so scope is correct.
- Screenshot: `shots/web-rm/p8-leaderboard-all.png`
- Known check: no matching entry found in `docs/10-testing/e2e/scenarios/` (grep). Not confirmed as known.

**RM-ORLA-1** · /assistant · free text "how many people are working today across my hotels?" · medium · bug
- Repro: as rm2, type the question and press Enter.
- Expected: a count across the 3 hotels for today (Europe/Berlin, 2026-12-20). Dashboard shows scheduled 31 and checked in 16 across the 3 hotels, so the answer can be checked against it.
- Actual: "requires specifying each hotel. Please confirm which hotel…". No number. An RM is asked to pick one hotel even though they have 3 in scope.
- Screenshot: `shots/web-rm/p9-orla-how-many-today.png`

**RM-ORLA-2** · /assistant · "Who's on today" chip · medium · bug
- Repro: as rm2, click "Who's on today".
- Expected: people on shift today (Sun 20 Dec).
- Actual: lists future dates first (Fri 25 Dec, Thu 24 Dec, Wed 23 Dec, Mon 21 Dec, Sun 20 Dec, ...) with "(+8 more)". It is not a count for today and does not say which hotel each name belongs to.
- Screenshot: `shots/web-rm/p8-assistant-count.png`

**RM-UI-1** · /users/[id] · Deactivate (temporary pause) · medium · flow (verify server side)
- Shown on an Active worker (Demo Noah Entwurf 150). The brief's gate says manager/RM may deactivate PENDING users only. The frontend gate `hooks/useEmploymentPermissions.ts` gives `canDeactivateEmployment: isAdmin || isScopedManager`, so the button is shown.
- Not clicked (it writes). Server behaviour not verified. Whichever is correct, UI and gate disagree.
- Screenshot: `shots/web-rm/h2-user-detail-1.png`

**RM-JOB-1** · /requests/broadcasts · Job requests list · medium · flow
- The list is empty for rm2 and for mgr12. The API call `GET /work-requests?is_broadcast=true` returns `total: 0` for both. Dashboard also calls `status=OPEN&...&is_broadcast=true` and gets nothing.
- The 2 OPEN requests per hotel that were seeded are in /requests (work requests, 6 Open in total; for example checker Fuggerstadt 2026-12-26, cleaners 2026-12-23) and are not broadcasts.
- Answer to "can a worker see open job requests?": from the web side, no broadcast-flagged open request exists for the RM either. Whether a worker sees the 6 open non-broadcast requests is for the worker-app agent to confirm. Not exercised from worker side here.
- Screenshots: `shots/web-rm/10-broadcasts.png`, `shots/web-rm/09-requests.png`

**RM-ANA-1** · /analytics · ASSIGNMENTS block · low · inconsistency
- Shows ASSIGNMENTS 674, and 510 completed. The breakdown lists Completed 510, In progress 16, No-show 0, Cancelled 0 (sum 526). The remaining 148 are not in any bucket (probably Confirmed, which is not listed).
- The per-hotel figures do add up (161+165+184 = 510 completed; 216+217+241 = 674; work requests 2+2+2 = 6 open).
- Screenshot: `shots/web-rm/12-analytics.png`

**RM-NAV-1** · /inspections, /rooms · URL access · low · security/flow
- /inspections (History: checker and admin in the sidebar) renders for RM with rows (Demo Englischer Garten, scores). /rooms (worker-only) renders "My rooms" for RM. Neither is linked in the RM sidebar. Data is scoped to rm2's hotels, so the impact is low, but the page gates do not match the nav gates.
- Screenshots: `shots/web-rm/19-inspections.png`, `shots/web-rm/22-rooms.png`

**Notes (no defect):**
- Parity, RM vs manager (mgr12, Demo Alsterhof): Hotel detail "Add to blocklist" is present for both. User detail buttons are identical (Upload photo, Cancel, Create user disabled on /users/new). Calendar buttons are identical. Attendance detail "Review attendance" is present for both. Room setup buttons were compared after picking a hotel for rm2 (`p4b`) and match the manager's (Select rooms, Same rooms as the day before, Copy from previous day, Save occupancy). No RM-only missing button found.
- Hotel create/edit and hotel group create/edit: refused for RM by message, as designed (matches "admin only").
- Analytics per hotel adds up to the All-hotels totals (see RM-ANA-1).

## 4. Isolation (rm2 looking at rm3, Demo West)

rm3 IDs were taken from rm3's own pages. All refused:
- UI: group `/hotel-groups/cmxv12v3h00eg13n8hyuz8akw` shows "Failed to load this hotel group", org-chart shows "You may not have access to this group", hotels show "You do not have access to this", user shows "Failed to load this user", attendance shows "not found or could not be loaded", assignment shows "not found or could not be loaded", request shows "Failed to load this work request". No rm3 data appears in the body text.
- API (direct GET from rm2's session): `/crm/hotels/*` 403 "Cannot access hotel"; `/crm/hotel-groups/*` 403 "Hotel group not in your scope"; `/users/*` 403 "User not in your scope"; `/work-requests/*` 403; `/assignments/*` 403; `/attendance/*` 403 (in UI).
- Result: isolation holds for RM to RM.
- Screenshots: `shots/web-rm/iso-rm2-*.png`

## 5. Writes

Every write made during this run:

| When (UTC) | Screen | What | Undo |
|---|---|---|---|
| 2026-12-19 23:36 | /dashboard (notice page) | Daily data-protection consent GRANTED for rm3 (`daily-access-gate`, "Grant" button). Needed to reach rm3's pages for isolation. | Removed by teardown (FK to seeded user). |
| 2026-12-19 23:37 | /assistant | Chip "Who's on today" (chat message stored) | Chat history removed by teardown. |
| 2026-12-20 ~05:1x | /assistant | Typed "how many people are working today across my hotels?" (chat message stored) | Same as above. |
| (logins) | /login | Login as rm2 (several times) and rm3 once. Auth logins only. | None needed. |

Nothing else was written. Not clicked: Save (any), Create user, Mark fulfilled, Deactivate, Withdraw, Request export, Reset password, Export my data, Publish / Save draft, Raise job request, Save occupancy, Review attendance, Cancel request, Add calendar entry (dialog only), Mark absent.

## 6. Not exercised

- Email-sending actions: create user (`/users/new` submit, RM may create Manager accounts), Reset password, forgot password, and the Export my data email-type path. Not exercised: sends email.
- Payslip fulfilment: not exercised. Mark fulfilled is a write that is not clicked.
- Save/Submit on any form (hotel, group, user edit, request, job request, room setup, occupancy, calendar entry). The RM's write paths were not tested on the server.
- Deactivate, Withdraw consent, Request export: writes, not clicked.
- /assignments/[id] and /assignments/calendar-entries: not reached.
- /requests/broadcasts/[id]: no broadcast exists.
- Calendar Day and Month views: not switched.
- Onboarding review queue approve/reject: queue empty for rm2 (no pending applicant in Süd).
- Worker-side visibility of open requests: the worker-app agent should confirm.
- Enhancement rating: not touched.

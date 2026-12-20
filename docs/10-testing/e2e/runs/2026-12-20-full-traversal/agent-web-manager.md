# Web app, manager traversal (agent: web-manager), 2026-12-20

Target: https://deepcleaninghub.de (production). Headless Chromium via Playwright 1.62.
Accounts: mgr12@demo-20261220.invalid (manager, Demo Alsterhof, group Demo Nord) for the main traversal;
mgr21@demo-20261220.invalid (manager, Demo Isartor, group Demo Süd) for isolation.
Screenshots: `shots/web-manager/` (file names quoted below). No admin account used. No email sent.

## 1. Coverage

| Screen | Status | Notes |
|---|---|---|
| /dashboard | visited | Today/tomorrow/week glance; payslip and review shortcuts |
| /onboarding (manager's own) | visited | Shows the worker checklist, not manager content |
| /onboarding/review-queue | visited | Opened edge-pending review modal; did NOT approve or reject |
| /requests (Work requests) | visited | Status filter, list |
| /requests/new | visited, write | Created and published one request for 2026-12-29, then cancelled it |
| /requests/[id] | visited, write | Detail of the test request |
| /requests/broadcasts (Job requests) | visited | Empty list |
| /requests/broadcasts/new | visited (form only) | Did not raise: raising notifies every eligible worker |
| /requests/broadcasts/[id] | not reached | No job requests exist to open |
| /assignments | visited | Filters, list |
| /assignments/[id] | visited, write | Opened test placement, cancelled it |
| /assignments/calendar-entries | visited | Lists calendar-plan placements |
| /assignments/calendar-entries/new | visited, write | Placed one worker on 2026-12-29, then cancelled |
| /calendar | visited | Day, Week, Month, Next |
| /attendance | visited | List |
| /attendance/[id] | visited | Read-only; did NOT click "Review attendance" |
| /payslips | visited | List only; did NOT click "Mark fulfilled" (emails) |
| /payslips detail | not reached | No per-row detail link found on the list |
| /hotels | visited | Lists only own hotel |
| /hotels/[id] | visited | Detail, "Add to blocklist" seen, not clicked |
| /hotels/new | visited | Refused: "Only admins can create hotels." |
| /hotels/[id]/edit | visited | Refused: "Only admins can edit hotels." |
| /hotel-groups | visited | Lists own group |
| /hotel-groups/[id] | visited | Detail |
| /hotel-groups/new | visited | Refused: "Only admins can create hotel groups." |
| /hotel-groups/[id]/edit | visited | Refused: "Only admins can edit hotel groups." |
| /hotel-groups/[id]/org-chart | visited | Refused: "Only Admins and Regional Managers can view org charts." |
| /users | visited | Search, Role and Status filters, pagination (Next) |
| /users/[id] | visited | Detail of a Hafenblick worker (see WM-11) |
| /users/[id]/edit | visited (form) | Did NOT save. Role and hotel fields disabled for manager |
| /users/new | visited (form) | Did NOT submit (creates user and emails) |
| /housekeeping (Board) | visited, write | Copy from previous day, occupancy on 2 rooms, assign 2 rooms (2026-12-21) |
| /housekeeping (Room setup) | visited, write | Floor minutes set to 36 then restored to 35 |
| /analytics | visited | KPI tiles, worker leaderboard preview |
| /leaderboard | visited | 33 workers, all names "Demo" |
| /notifications | visited | Empty |
| /notifications/[id] | not reached | No notification rows |
| /profile | visited | Edit profile form opened, not saved; consent status shown |
| /settings | visited | Language list and export control seen; no language switch |
| /assistant (Orla) | visited, write | Asked "who is working today?" (creates a chat record) |
| /inspections (History) | visited | Renders for manager (sidebar hides it, see WM-14) |
| /rooms | visited | Worker-only page renders for manager (WM-14) |
| /archive | visited | Refused: "Only admins can view the archive." |
| /login | visited | Login as mgr12 and mgr21 |
| /forgot-password, /reset-password | not exercised | Sends email |
| error.tsx, not-found.tsx | not exercised | Not triggered |

Visited: 40 screens (incl. refused gates). Partial: 0. Not reached: 4 (listed above).

## 2. Element map (what each control did)

- **Dashboard**: "Show all (10)" and hotel name expanders visible; "Mark fulfilled" and "Review" in "Needs your attention" not clicked (email / review).
- **Users list**: Search filters rows (tested "Luis", 2 matches). Role select: Checker -> 4 checkers (correct). Status select "Inactive" -> one row, labelled "Deleted" (WM-6). Next -> page 2 with 20 more rows (pagination works). "New user" not clicked.
- **User detail**: Edit (x3 sections) opens edit form; "Deactivate (temporary pause)" and "Create contract" not clicked; "Evaluate with work permit required" checkbox not toggled.
- **User edit form**: Email, Role, Assigned Hotel disabled for manager; "Only admins and regional managers can change a user's role." shown. First/last name, phone, skills, Active editable. Save not clicked.
- **Hotel detail**: Shows Address, Timezone, Manager (self), Regional manager link, Geofence "Not set", rooms logged today, room status list. "Add to blocklist" not clicked.
- **Hotel group detail**: Regional manager link, Billing info (shown), hotels in group (Alsterhof only).
- **Work request form**: Hotel select, Shift for (Worker/Checker), Position (free text), Workers needed, date, time, hourly rate, currency (free text, "EUR" default), description, requirements. "Save draft" and "Publish" exist. Publish works and reaches a detail page with Cancel. Cancel asks for an optional reason.
- **Assignment detail**: Reassign, Cancel (dialog with optional reason, Keep / Cancel assignment), "Start shift" (see WM-13, not clicked on future shift).
- **Calendar entry form**: Hotel select, Worker select (lists Nord group staff, see WM-11), date, "Place worker". Submit redirects to /assignments; placement shows Confirmed immediately.
- **Calendar**: Day/Week/Month toggle, Prev/Today/Next. Day view has "Daily Shift Summary" with Edit. Cancelled placement stays visible (Jan 2027 view, 28 Jan entry). Correct per scenario 24.
- **Attendance detail**: Read-only fields; "Review attendance" button (not clicked).
- **Review queue modal**: applicant details, documents list, "Upload" buttons (all disabled for the manager, checked), Reject and "Confirm contract & approve" (not clicked).
- **Room board, Board tab**: Day date input. "Select rooms", "Same rooms as the day before", "Copy from previous day" (stages changes; "Discard changes" and "Save occupancy (N)" appear). Per room occupancy select (Not set / Departure / Stayover / Departure + arrival / Arrival / Occupied / Vacant). Per floor "Set all on …" select. Save persists (verified by reload).
- **Room board, select mode**: Checkbox per room, "Select all shown", "Assign to" cleaner select (assigns immediately, no save), "Ideal minutes" with "Set minutes", "Done".
- **Room board, Room setup tab**: Paste room list / Import rooms (0) (not clicked), "Save default" (disabled), per-floor minutes input "Set for floor", per-room buttons that take a room off the board (not clicked).
- **Analytics**: KPI tiles, work-request breakdown, assignments, attendance, worker leaderboard preview, "View full leaderboard".
- **Leaderboard**: ranked table, Demo names only (33 rows, one header row).
- **Profile**: name, phone, "Edit profile" (First name, Last name, Phone), "Reset password" (not clicked, emails), consent status "Granted" with Withdraw (not clicked), "Export my data / Request export" (not clicked).
- **Settings**: theme (System/Light/Dark), language list (Deutsch, English, اردو, العربية, Français, Українська), "Export my data" (not clicked).
- **Orla**: History, Copy, New chat, suggestion chips, text input.

## 3. Findings

Format: id · screen · element · severity · category, then repro, expected vs actual, screenshot.

**WM-1 · /assistant (Orla) · "who is working today?" · high · bug**
- Repro: As mgr12, after cancelling the 29 Dec placement for Demo Noah Fiktiv 32 (see Writes 1), ask Orla "who is working today?".
- Expected: today's (Sun 20 Dec, Berlin) workers at Demo Alsterhof, cancelled placements excluded.
- Actual: answer lists future shifts, not today: "Demo Noah Fiktiv 32 on Tue 29 Dec; Demo Amira Probe 30 on Sat 26 Dec; ... (+8 more)". The Noah 29 Dec entry is Cancelled in /assignments.
- Screenshot: `shots/web-manager/as-02-orla-who-is-working-today.png`

**WM-2 · /housekeeping (Board, Copy from previous day) · copy action · medium · bug**
- Repro: Day = 2026-12-21 (no occupancy saved), click "Copy from previous day", then "Save occupancy (24)".
- Expected: occupancy copied, cleaning progress reset for the new day (a day nobody has cleaned yet).
- Actual: "Clean" count on 21 Dec goes 0 -> 11 and "To clean" 0 -> 13. Cleaning status ("Clean") from 20 Dec is carried over, so the new day's board reports rooms as already cleaned.
- Screenshots: `h-03-...before-copy.png`, `h-04-...after-copy.png`, `h-06-...staged.png`, `h-07-...saved-occupancy.png`.

**WM-3 · /housekeeping (Board) · copy staging · low · flow**
- Copy only stages changes in the browser; the summary counts ("Not given out 24") do not update until "Save occupancy (24)" is pressed. Nothing indicates the copy is unsaved except the "Discard changes" button. Expected a clear unsaved-changes state or immediate save.

**WM-4 · multiple screens · date and time formats · medium · inconsistency**
- Five formats on the web for the same kind of value:
  - `Sat, 26 Dec 2026` (/assignments list, assignment detail "Shift")
  - `26/12/2026` (/assignments/calendar-entries, /calendar)
  - `20/12/2026, 04:38:10` (timestamps)
  - `19/12/2026, 11:30:00` (attendance, with seconds)
  - `12/20`, `Mon 12/21` (dashboard "This week at a glance", US order)
  - `2026-12-29` raw ISO (work request detail "Shift date")
- Expected: one format (the app uses DD/MM/YYYY elsewhere).

**WM-5 · /requests (Work requests) · POSITION column · low · i18n**
- Position column shows raw enum values in lowercase: "checker", "cleaner". Expected translated labels, as the Users and Assignment columns show.

**WM-6 · /users (Status filter) · low/medium · inconsistency**
- Status filter option is "Inactive", the row for edge-left@ (inactive) reads "Deleted". Expected same word in filter and row.

**WM-7 · /users/[id] (Permissions block) · low · copy**
- Permission tokens shown raw to a manager: "hotels:read / rooms:read / hr:payslip:request / calendar:absence:write-own …". Expected labels, or hide the block.

**WM-8 · /attendance/[id] · low · inconsistency**
- "Minutes worked 473" next to "Earned 1h 30m". List uses "7h 53m". Expected one unit style.

**WM-9 · /hotels/[id] (rooms logged today) · low · copy**
- Room number and worker name run together: "101Demo Noah Fiktiv 32", "104Demo Lena …". Expected a separator.

**WM-10 · /hotel-groups/[id] · Billing info · medium · security (confirm intent)**
- A manager sees "Billing info: seed:demo-20261220". If real group billing data shows here in production, a hotel manager should not see it. Confirm whether this field is meant to be visible to managers.

**WM-11 · /users, /users/[id], /assignments/calendar-entries/new · group-wide staff visibility · high · security (confirm intent)**
- mgr12 (manager of Demo Alsterhof only) sees all Demo Nord staff: Hafenblick workers (w1301 …), Förde Kiel checker chk131, the Kiel and Hafenblick people in the Users list and the placement worker picker. The user detail of Demo Luis Platzhalter 80 (Hafenblick) shows "Deactivate (temporary pause)" and "Create contract".
- mgr21 (Demo Süd) sees only Süd staff, so scope is hotel-group wide, not hotel-wide.
- Expected: unless group-wide visibility is the intended product rule, a hotel manager should see only own hotel's staff. Needs owner decision; the direct-URL probes in section 4 were refused, so this is list/detail scope, not URL access.

**WM-12 · /requests, /requests/broadcasts, /assignments · naming · low · copy**
- Three names for staffing: "Work requests" (/requests), "Job requests" (/requests/broadcasts), "Calendar plan placements" (/assignments/calendar-entries). The "Work request" form says "Shifts open for staffing"; the broadcast form says "Raise a shift to every eligible worker". Expected one term per concept.

**WM-13 · /assignments/[id] (future shift) · "Start shift" · medium · flow**
- Assignment for Tue 29 Dec shows "Start shift" enabled (seen before cancel). Expected: start only on the shift day or inside a window. Not clicked.
- Screenshot: `a-04-assignment-detail-29dec.png`

**WM-14 · /inspections (History), /rooms · role gate mismatch · medium · security/flow (confirm)**
- Sidebar hides History from manager (roles checker+admin) and Rooms (worker only), yet /inspections renders scores for Demo Alsterhof rooms and /rooms renders "My rooms". Expected either intended access or a refusal like /archive gives. Confirm.

**WM-15 · /users/[id] out of scope · low · copy**
- Other-hotel users show "Failed to load this user. They may have been removed." Misleading for a scope refusal. Expected "not in your scope" wording, or a neutral message.

**WM-16 · /leaderboard, /analytics · zero rows · low · data/inconsistency (re-check)**
- First pass (~04:40Z): top five analytics rows and most of the leaderboard showed 0 completed and 0.00 rating while the analytics header showed 553 completed. Second pass: top row shows 16 completed, 85.50 rating, and most rows still 0. Tier column blank. Not reproduced consistently; re-check ranking and whether rows with zero completions should be listed.

**WM-17 · /onboarding/review-queue modal · checked, no defect**
- All "Upload" buttons in the review modal are disabled for the manager. Recorded as a pass for the 2026-08-12 class of defect (scenario 08, item 11).

**WM-18 · /requests/broadcasts/new · F-002 lead · not confirmed (refuted)**
- Static lead in findings-raw F-002 (`role === "CHECKER"` vs lowercase auth roles) does not apply here: `frontend/app/(protected)/requests/broadcasts/new/page.tsx` compares its own `target_role`, which is uppercase `WORKER | CHECKER` by design. The form works for a manager. Recommend removing F-002.

**WM-19 · Orla history/answer quality · covered by WM-1.**

## 4. Isolation (mgr12 vs mgr21)

| Probe (as mgr12) | Result |
|---|---|
| /hotels/[Isartor id] | UI: "You do not have access to this." API GET: 404 NOT_FOUND |
| /hotels/[Isartor id]/edit | "Only admins can edit hotels." |
| /users/[mgr21 user] and /users/[mgr21 user]/edit | UI: "Failed to load this user." API GET: 403 "User not in your scope" |
| /attendance/[Isartor attendance id] | UI: "not found or could not be loaded." API: 403 "Cannot access this attendance record" |
| /assignments/[Isartor assignment id] | UI: "not found or could not be loaded." API: 403 "Cannot access this assignment" |
| /hotel-groups/[Süd group id] | "Failed to load this hotel group." |

Isolation of hotels, users, attendance, assignments and groups between Nord and Süd holds for direct URL and API. WM-11 is the one scope question (within group Nord).

## 5. Performance and errors

- Page load (domcontentloaded + networkidle + 1.5 s), measured: most pages 2.5–4 s; slowest /assignments/calendar-entries 5.6 s; /assignments 4.1 s, /attendance 3.9 s, /users 3.8 s, /inspections 3.9 s. Acceptable but slow on a phone; this number is a pessimistic upper bound because of the fixed 1.5 s wait.
- Console errors: none on any page after login. Pre-login 401s on /auth/me and /auth/refresh are expected.
- Failed API calls after login: none on mgr12 pages. For mgr21 before consent was granted, every data endpoint returned 403 while the daily notice gate was up. Server-side gate is working; the page fires all calls behind the gate (noise, low).
- Pagination: Users shows 20 rows per page and Next works (checked on mgr12 and mgr21). Only one hotel per manager, so per-hotel lists with 10-20 people were not stress-checked beyond that.

## 6. Web/app notes (what a manager mobile app may lack or differ on)

- Hotel groups view, org chart (RM/admin only), and hotel-group billing info. Mobile manager app has no group view.
- Room board: floor-wide occupancy select, "Same rooms as the day before", "Copy from previous day", room minutes per floor, room setup via pasted room list. A mobile board is unlikely to cover bulk copy and paste import.
- Calendar: Month view and "Daily Shift Summary" with Edit.
- Job requests: broadcast form with skills and headcount. Work requests with Save draft and Publish.
- Payslip requests list and dashboard shortcut ("Mark fulfilled"). Whether the mobile manager app has this queue was not checked here.
- Review queue modal shows submitted documents by type and Reject / Confirm contract & approve.
- Settings: "Export my data" (Excel). Profile: "Request export" for documents and audit trail.
- Analytics page with KPI tiles and leaderboard preview.
- Orla: History, Copy, New chat; suggestion chips. Mobile Orla is the same assistant but the web has chat history.
- Consent: daily notice gate on every login day, and Withdraw consent on profile.
- Language: six locales on the web (Deutsch, English, اردو, العربية, Français, Українська). Dates and numbers differ per locale (WM-4).

## 7. Writes

All writes were made as mgr12 unless stated. Production demo tenant only.

1. **Calendar placement, created then cancelled.** Worker Demo Noah Fiktiv 32 (w1201) placed on Demo Alsterhof for 2026-12-29 via /assignments/calendar-entries/new. Assignment id `cmxv1p41b00c2f4xqcx3dipg2`. Cancelled via /assignments/[id] with reason "QA test placement, removed by traversal run". Final status: Cancelled (row stays, by design).
2. **Work request, published then cancelled.** /requests/new, Demo Alsterhof, Worker, position "QA test position", 1 headcount, 2026-12-29 07:00–15:00, description "QA traversal test, to be cancelled". Request id `cmxv1qzhw00ewf4xq7zzhl6zl`. Cancelled with reason "QA traversal test cleanup". Final status: Cancelled.
3. **Room board 2026-12-21, copy and save.** "Copy from previous day" then "Save occupancy (24)". 24 room occupancy rows written on 2026-12-21 (copied from 2026-12-20). Undo: set those rooms back to "Not set" on the 21 Dec board, or teardown.
4. **Room board 2026-12-21, occupancy on 2 rooms.** Room 301 set to Departure, room 302 set to Arrival, saved. Undo: set both to Not set.
5. **Room board 2026-12-21, assignment.** Rooms 303 and 304 assigned to Demo Finn Entwurf 46 (cleaner) via select mode. Undo: unassign (select mode, Assign to, clear) or teardown.
6. **Room minutes.** 3. OG floor set to 36 min (rooms 301–308), then restored to 35. Net: no change; 2 writes.
7. **Consent (mgr21, not mgr12).** Daily data-protection notice granted for mgr21 through the UI gate, so isolation tests could run. ConsentRecord GRANTED. Also the gate posts a notice-request on load. Undo: teardown (FK to seeded user), as for mgr12, rm1, rm2 on 2026-12-19.
8. **Orla chat.** One conversation created by "who is working today?". Undo: delete from History if the product allows, else teardown.
9. Logins (mgr12, mgr21) and page loads: session records only.

No other writes. Consent for mgr12 was already granted earlier today (no new write).

## 8. Not exercised (and why)

- Create user (/users/new submit): sends welcome email.
- Forgot / reset password, Profile "Reset password": sends email.
- Payslip "Mark fulfilled" (list and dashboard): emails the worker.
- Raise a job request (broadcast): notifies every eligible worker.
- Review queue Approve, Reject, Confirm contract: state change to real applicant (demo, but outcome-changing); not needed for the traversal.
- Attendance "Review attendance" (verify): write to a real attendance record.
- User edit save, Deactivate, Create contract, Evaluate with work permit toggle: writes to demo users, not needed for coverage.
- Hotel edit and hotel-group create/edit save: refused by role, nothing to save.
- Hotel "Add to blocklist": write.
- Profile edit save, Withdraw consent, Export my data / Request export: write or email.
- Language switch in Settings: persists user preference; not needed.
- Notifications "Mark all as read": write.
- Assignment Reassign, Start shift: state change; Start shift is a WM-13 candidate, not clicked.
- Room setup import (paste list), per-room take off board, default minutes save: write to room master data.
- Orla follow-up actions (confirmations): none asked.
- /requests/broadcasts/[id], /payslips detail, /notifications/[id]: no rows exist.
- Error and not-found pages: not triggered.
- Mobile apps and checker/worker surfaces: other agents.

## Summary counts

- Screens visited: about 40 (incl. refused gates) of the web inventory. Not reached: 4.
- Findings: high 2 (WM-1, WM-11); medium 5 (WM-2, WM-4, WM-10, WM-13, WM-14); low 9 (WM-3, WM-5, WM-6, WM-7, WM-8, WM-9, WM-12, WM-15, WM-16). WM-17 is a pass, WM-18 a refuted lead; neither counted.
- Blockers: 0.

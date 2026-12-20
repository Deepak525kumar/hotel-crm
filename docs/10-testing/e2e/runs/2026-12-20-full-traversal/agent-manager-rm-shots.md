# Manager app, regional manager (rm2) screenshot review, 2026-12-20

Scope: static review of `shots/manager-rm/` (00, 10 to 25), checked against `mobile/manager-app/src/app/` and `backend/src`. Account rm2@demo-20261220.invalid, group Demo Süd (München), hotels Demo Isartor, Demo Englischer Garten, Demo Fuggerstadt. No simulator runs, no code edits, no writes. Comparison set: `shots/manager/` (mgr12, one hotel).

Already-known IDs are marked "seen again" and not re-described.

## Coverage (route → shot → what it showed)

| Route (file) | Shot | What it showed | Verdict |
|---|---|---|---|
| login → `/` | 00-after-login.png | Home behind the iOS "Save Password?" sheet (system UI, not the app) | Visited, sheet only |
| Home `(app)/index.tsx` | 10-home.png | Scope "All" under a "Hotel groups" chip; Present 16/31; Absent 0; Open requests 0; three named hotel cards (Englischer Garten 10/5/5, Fuggerstadt 10/4/6, Isartor 11/7/4); Needs attention: Payslip Requests 6; Orla over the section heading | Visited |
| Calendar plan `calendar.tsx` | 11-calendar.png | Scope "All", Placements, Mark absence, "Nothing scheduled", no date, no hotel sections | Visited, contradicts Home (RM-A2) |
| Users `team.tsx` | 12-team.png | REGIONAL MANAGER 1 (self), MANAGER 3 (mgr21/22/23), CHECKER 4, rows cut off; no hotel column | Visited |
| Attendance `attendance.tsx` | 13-attendance.png | Last 7 days; Still checked in 0, Late 13, Absent 0; Sat Dec 19, 22 rows, each row names its hotel (Demo Isartor on the rows shown) | Visited (Today tab not captured) |
| More `more.tsx` | 14-more.png | Profile card "Regional manager"; tiles Assignments, Attendance, Room board, Work requests; Review Queue, Payslip Requests, Docs | Visited |
| Reports `reports.tsx` | 15-reports.png | Subtitle "Export team data as a file"; Type Attendance, Last 30 days, XLSX; ISO range | Visited, not exported |
| Work requests `requests.tsx` | 16-requests.png | Six visible Open rows, all Süd hotels (Fuggerstadt, Englischer Garten, Isartor); titles "checker" and "cleaner" | Visited, list cut off |
| New job request `requests/new-broadcast.tsx` | 17-requests-new-broadcast.png | Hotels "Select", Date 2026-12-20, Start 08:00, End 16:00, Skills CLEANER | Visited, not submitted |
| Review Queue `review-queue.tsx` | 18-review-queue.png | "Review queue empty" | Visited, emptiness unverified (RM-A12) |
| Hotels `hotels.tsx` | 19-hotels.png | Demo Englischer Garten (München), Demo Fuggerstadt (Augsburg), Demo Isartor (München), all Active | Visited, scope correct |
| Hotel groups `hotel-groups.tsx` | 20-hotel-groups.png | One group, Demo Süd (München), Active, RM "Demo Jonas Platzhalter 82", three hotels nested | Visited, scope correct |
| Room board `housekeeping.tsx` | 21-housekeeping.png | "Choose a hotel" field, Sun Dec 20 stepper, a second "Choose a hotel" row, empty body | Visited, no room state reached |
| Payslip Requests `payslips.tsx` | 22-payslips.png | Nine rows, period 2026-11-01 to 11-30, cuid subtitles, REQUESTED / FULFILLED; the ninth row's status is under Orla | Visited |
| Analytics `analytics.tsx` | 23-analytics.png | Scope "All"; Open requests 6, Total shifts 674, Completed 510, No-shows 0, On-time 85%, Quality 88%, Avg rating 86.0, Rooms completed 1510 | Visited |
| Leaderboard `leaderboard.tsx` | 24-leaderboard.png | Scope "All"; top 9 visible, 91.3 to 96.5, Elite pills; no hotel per row; row 8 average under Orla | Visited |
| Assistant `assistant.tsx` | 25-assistant.png | Empty chat; chips Who's on today, Who has clocked in, Who's off, My payslips, My contract, My documents, My hours, My messages; worker placeholder | Visited, no question sent |

Not captured in this set: Calendar "Placements" and "Mark absence", Users filters and rows past 4 checkers, Attendance "Today" tab, Documents, Notifications, Profile, Team detail, Work request detail, every scope picker's options, and the room board after a hotel is chosen.

## Findings

Severity: high / medium / low. Category: bug, inconsistency, flow, security, copy, i18n, a11y, layout.

**RM-A1 · Calendar plan · day list · expected: today's shifts across the three Süd hotels, grouped by hotel, with a date in the header (Home says Scheduled 31 today) · actual: "Nothing scheduled" on Sun 20 Dec, no hotel sections, no date; a one-hotel manager sees a DEMO ALSTERHOF section with shifts on the same day (manager MA-26) · high · bug (verify: scope or date query in `calendar.tsx`, summaries lookup near :424, not traced) · shot 11-calendar.png**

**RM-A2 · Home · "Open requests" card value · expected: the same count as Work requests and Analytics for the group · actual: Home shows 0; Analytics shows 6; Work requests shows at least 6 Open rows · medium · inconsistency · shot 10-home.png, 23-analytics.png, 16-requests.png · seen again: MA-9 (RM-specific: group-wide total is 0 on Home)**

**RM-A3 · Home, Analytics, Leaderboard · "Hotel groups" chip and "Scope: All" · expected: a label that says what the chip does and which hotels "All" covers (three hotels, two cities) · actual: teal "Hotel groups" chip with no explanation, "All" with no hotel list or count; it is unclear whether the chip is a filter or a title · medium · copy · shot 10-home.png, 23-analytics.png, 24-leaderboard.png**

**RM-A4 · Room board · hotel picker · expected: one hotel picker that lists the three Süd hotels · actual: an input "Choose a hotel" and a second, separate "Choose a hotel" row below it, with no hotel names visible; the room board for the three hotels is never reached · medium · flow (verify: second row may be an empty dropdown list) · shot 21-housekeeping.png**

**RM-A5 · Leaderboard · rows · expected: each worker's hotel shown, or the scope filter applied, so an RM with three hotels can tell rows apart · actual: rows show name, completed shifts and average only; no hotel; row 8's average is under the Orla button · medium · flow / layout · shot 24-leaderboard.png**

**RM-A6 · Users · list scope · expected: the people of the three Süd hotels only, with a hotel for each person · actual: no hotel column, so scope cannot be confirmed on screen; counts are 1 RM, 3 managers, 4 checkers, rows past that cut off · medium · security (verify; MA-19 class) · shot 12-team.png · seen again: MA-19**

**RM-A7 · Review Queue · empty state · expected: empty only if no pending item sits in the three hotels · actual: "Review queue empty"; the one-hotel manager saw one PENDING item (manager MA-17 shot 31), so the RM result cannot be explained from the screen · low (unverified) · bug? · shot 18-review-queue.png · gate note below: server admits RM (backend/src/modules/employee-management/routes.ts:18), so the role gate is not the cause. Check the reviewer's scope filter against the DB**

**RM-A8 · Work requests · titles · expected: translated role labels, as commit d1b61dc9 intends · actual: lower-case raw enums "checker", "cleaner" as titles · medium · i18n · shot 16-requests.png · seen again: MA-12**

**RM-A9 · New job request · Hotels, Date, Skills · expected: Hotels lists the three Süd hotels as a choice; Date as a locale date; Skill label matches the list · actual: Hotels "Select" with nothing chosen; Date 2026-12-20 (ISO); Skills "CLEANER" in upper case while the list shows "cleaner" · low · inconsistency · shot 17-requests-new-broadcast.png · seen again: MA-13, MA-14, CR-1**

**RM-A10 · Payslip Requests · rows · expected: employee name and human status for a group-wide list · actual: raw cuid subtitles, REQUESTED / FULFILLED enums, no employee or hotel; for the RM the list spans three hotels, so ownership is unreadable · high · bug · shot 22-payslips.png · seen again: MA-11. Count check passed: six REQUESTED rows visible, matching Home "Payslip Requests 6"**

**RM-A11 · Assistant · chips and placeholder · expected: chips an RM would use (who is working across my hotels, open requests) · actual: the same worker chips as a manager (My payslips, My contract, My documents, My hours, My messages); placeholder "Ask about your shifts, contract or messages" · medium · flow · shot 25-assistant.png · seen again: MA-23. Orla answers for RM not tested (RM-ORLA-1 class, WM-1 class)**

**RM-A12 · Analytics vs Leaderboard · average rating · expected: consistent average, with its basis stated · actual: Analytics "Average rating 86.0" beside a leaderboard of 91.3 to 96.5; no stated basis or period · medium · inconsistency · shot 23-analytics.png, 24-leaderboard.png · seen again: MA-10, WSTAFF-9**

**RM-A13 · Orla button · several RM screens · expected: content fully visible above the floating button · actual: Orla covers the Home heading and Payslip card corner, the Users chevron on row 2, the Attendance row 3 status pill, the Work requests last row, the New job request "Workers needed" field, the Analytics heading, the Leaderboard row 8 value, the Payslip row 9 status, and the More "Docs" row · medium · layout · shots 10, 12, 13, 16, 17, 22, 23, 24, 14 · seen again: W-R20, MA-8, MA-24**

**RM-A14 · Work requests, Home, Analytics, Leaderboard · the "Open" count of work requests and RM scope · expected: every hotel name present on rows · actual: rows and leaderboard show hotel names only on Work requests; the RM's hotel-scoped views lack a hotel label · low · flow · shots 16, 24**

**RM-A15 · Reports · date range and subtitle · expected: localised date range · actual: "2026-11-20 – 2026-12-20" ISO form · low · copy · shot 15-reports.png · seen again: MA-18, CR-1**

**RM-A16 · Hotel groups · RM name · expected: the name labelled as "Regional manager" · actual: "Demo Jonas Platzhalter 82" unlabelled under the group name · low · copy · shot 20-hotel-groups.png · seen again: MA-20**

**RM-A17 · More · Docs tile label · expected: "Documents" as the screen title · actual: "Docs" · low · inconsistency · shot 14-more.png · seen again: MA-22**

## Gate check (role) against the route files

No RM-specific "not allowed" or role-empty screen was seen. Every screen in this set rendered content for RM. Route-level checks:

- `(app)/index.tsx` / `index.tsx:31`: admission routes RM into the app. No gate failure seen.
- `(app)/team.tsx:32, 81`: RM is in ROLES and in the order list. Users rendered.
- `hotel-groups.tsx`: no client role gate on read. Shows the RM's own group only (intended). Only the create and edit buttons are admin-gated (`:77`).
- `hotels.tsx:46-51`: delete and archive gated to `role === 'admin'`. RM sees no delete control. Correct.
- `review-queue.tsx`: no client role gate. Server route `employee-management/routes.ts:18` admits `['admin','manager','regional_manager']`. Permission `employees:review-queue-read` sits at `backend/src/config/constants.ts:202` and `:320`. RM inherits MANAGER_PERMISSIONS (`constants.ts:359`). I did not trace which array holds each token, so this is a partial check.
- `admin/archive.tsx:55, 84`: admin-only redirect to Home. Correct for RM.
- `requests/new.tsx:102-103`: role options use `t('roles.*')`, yet the list shows raw enums (RM-A8). Translation exists; the list and titles do not use it.
- `payslips.tsx:28`: RM read access is gated server-side by `requirePayslipReadAccess()`; the screen works.
- `analytics.tsx`, `leaderboard.tsx`, `housekeeping.tsx`, `calendar.tsx`: no client role check; scope comes from `scopeOf(user)` (`(app)/index.tsx:111`).

Grep result for `=== 'manager'` alone in these files: none. The only exact-match role checks in the screens are `role === 'admin'` and `role === 'manager'` at `review-queue.tsx:77`, which is an assign flag, not a gate.

## Differences vs manager role (mgr12 set, shots/manager/)

- **Home:** RM shows a "Hotel groups" chip and "Scope: All" with three named hotel cards and group totals. Manager shows a "Hotels" pill, one hotel card with no name (MA-6), plus an "Off today" card and a TOMORROW card. The totals add up for RM: scheduled 10+10+11=31; checked in 5+4+7=16; not yet in 5+6+4=15; 16+15=31. Absent 0. (PASS)
- **Calendar plan:** manager sees a DEMO ALSTERHOF section with shifts; RM sees "Nothing scheduled" (RM-A1).
- **Hotels:** RM sees the three Süd hotels only, correct cities. Manager saw one (Alsterhof). (PASS)
- **Hotel groups:** RM sees his group with three hotels nested. Manager saw one hotel. (PASS, apart from RM-A16)
- **Users:** RM sees 3 managers; manager saw 1 manager and 4 checkers. Consistent with scope, but unverifiable without a hotel column (RM-A6).
- **Work requests:** RM sees at least six open rows across three hotels; manager saw two.
- **Review Queue:** RM empty; manager had one PENDING item (RM-A7).
- **Payslip Requests:** nine rows for both; the six-REQUESTED count matches Home for RM.
- **Analytics:** RM Open requests 6 vs Home 0 (RM-A2). Manager: 6 vs Home 0 (MA-9). Same defect, group level.
- **Assistant:** the same worker chips for both roles (RM-A11, MA-23).
- **Attendance:** RM rows name their hotel (Demo Isartor). Manager rows have no hotel name because there is one hotel. Late count 13 for RM over 7 days vs 5 for manager; not comparable without the same range.

## Capture gaps

- **00-after-login.png:** the Save Password sheet covers Home. Not an app defect.
- **Scope pickers:** no picker was opened on Home, Analytics, Leaderboard or Calendar. Whether "All" can be narrowed to one hotel, and what the picker lists, is not known.
- **Calendar:** the day list for other dates, and any Placements or absence flow, were not captured. RM-A1 is a single-day observation.
- **Room board:** no hotel was chosen, so the board, status chips and floor summaries for the RM were not seen.
- **Users:** rows after the fourth checker were cut off; the hotel of each person is not shown, so the scope check is incomplete.
- **Attendance:** the Today tab was not captured. The Home "Checked In 16" and the 7-day "Still checked in 0" cannot be compared yet.
- **Work requests and Payslips:** the lists are cut off, so the total count of open or REQUESTED rows is not confirmed.
- **Leaderboard:** only rows 1 to 9 visible.
- **Review Queue:** emptiness is unverified (RM-A7).

## Writes

None. Read-only review. No sign-in was performed by this agent; no request, shift, placement, absence, approval, payslip or export was submitted.

## Not exercised

- Scope picker options on Home, Analytics, Leaderboard and Calendar: the picker sheet was not opened.
- Calendar Placements and Mark absence (would write).
- Room board after hotel choice: not reached.
- Approve or reject in Review Queue (would write).
- Export on Reports (produces a file).
- New job request or new work request submit (would write, and broadcast to workers).
- Orla questions and mic (not sent).
- Documents, Notifications, Profile, Team detail, Work request detail, hotel group edit: not captured.
- Any second RM account (rm3) for scope comparison.

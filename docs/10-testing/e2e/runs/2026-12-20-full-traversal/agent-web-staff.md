# Agent web-staff: web app as worker and checker (2026-12-20)

Slice: `https://deepcleaninghub.de` (web), roles worker (w2101, Demo Isartor) and checker (chk211, Demo Isartor), plus edge-left and edge-pending. Headless Playwright (Chromium headless shell 1148), scripts in `/private/tmp/claude-501/s/125770755489/scratchpad/pw-web-staff/`. Screenshots in `shots/web-staff/`. Password read from the scratchpad file at run time and never written to any output.

Known defects were not re-reported. Scenario `07-frontend-ui-playwright.md` and the README history were checked for overlap; the consent placeholder finding is F-001 from `findings-raw.md` and is recorded here only as the web-side confirmation.

## 1. Coverage

Legend: V = visited, P = partial, N = not reached (reason), R = refused (access checked, correctly or not, see findings).

### Worker (w2101)
| Screen | Status | Notes |
|---|---|---|
| /login | V | Login OK. Failed-login path not tested. |
| Daily consent gate (ConsentGate) | V | Granted. Screenshot `w2101-consent.png`. |
| /dashboard | V | Upcoming schedule, documents, performance tiles. |
| /calendar (Day/Week/Month/Prev/Next/Today) | V | Details → not clicked. |
| /attendance (All/Today/Last 7 days/This month/Still checked in) | V | Row detail /attendance/[id] N (no row chosen). |
| /rooms | P | Edit opened and cancelled. Add / Remove not used (writes). Start/Finish does not exist on web. |
| /requests/broadcasts (Job requests) | V | Empty, no request to accept. Accept N (none exist). |
| /requests (Work requests) | V | Reachable by worker, not in sidebar. Previous/Status select tried. |
| /requests/[id], /requests/broadcasts/[id] | N | No rows to open. |
| /requests/new, /requests/broadcasts/new | R | Shown "Only managers and admins..." message. |
| /assignments | V | |
| /assignments/[id] | V | Own assignment; Cancel and Check in buttons seen, not clicked. |
| /assignments/calendar-entries | V | Lists the worker's own placements only (verified by API). |
| /assignments/calendar-entries/new | R | Refusal message. |
| /leaderboard | V | Ratings and completion column checked (see findings). |
| /notifications | V | Unread view. Read view empty as expected. Show All not reached (select only). Mark all as read N (changes shared notification state). |
| /notifications/[id] | V | Mark as read not clicked. |
| /profile | V | Edit profile dialog opened and cancelled. Mark absence dialog opened and cancelled. New payslip request dialog opened and cancelled. Reset password N (sends email). Withdraw consent N (changes consent). Request export N (may email). |
| /settings | V | Language EN → DE → AR → EN (restored). Theme select seen. Export my data clicked. |
| /assistant (Orla) | V | One question sent (see Writes). |
| /onboarding | V | Worker onboarding "complete" state. |
| /payslips | R | Blank page, no message. The dashboard links to it (see WSTAFF-16). |
| /hotels, /hotels/new | V / R | /hotels renders the list for worker (WSTAFF-3). /hotels/new refused, message shown. |
| /hotel-groups | P | "Failed to load hotel groups" (403 from API). |
| /users, /users/new | R | Refusal messages. |
| /housekeeping, /analytics, /archive, /onboarding/review-queue | R | Refusal messages (archive and analytics blank-ish, see WSTAFF-7). |
| /inspections | R | Blank page for worker, no message. |
| /org-chart | N | Not a route (404 page, correct). |
| /forgot-password, /reset-password | N | Sends email. |

### Checker (chk211)
| Screen | Status | Notes |
|---|---|---|
| Daily consent gate | V | Granted. |
| /dashboard | V | |
| /inspections (History) | V | "Waiting for inspection" empty; scored list visible. Details → dead end (WSTAFF-5). Next pagination tried. |
| /calendar (Week) | V | |
| /attendance (Last 7 days, Still checked in, All) | V | |
| /requests/broadcasts | V | Empty. |
| /requests | V | Visible to checker (WSTAFF-4). |
| /leaderboard | V | |
| /notifications (Read) | V | |
| /profile | V | Edit profile opened and cancelled. Withdraw, Reset password, Request export N. |
| /settings | V | Export my data not clicked for checker. |
| /rooms | V | Route open for checker, shows empty "My rooms" (WSTAFF-14). |
| /assignments/[id] (from History Details) | R | 403 from API, dead-end message. |
| Record an inspection | N | Not on web. The web has no inspection-recording screen (see Web/app notes). |

### Edge accounts
| Account | Status | Notes |
|---|---|---|
| edge-left | V (pass) | Login API 403, page says "Account is disabled". Refused correctly. |
| edge-pending | V | Logs into dashboard, consent granted, /onboarding shows "Under Review" with upload buttons (WSTAFF-6). |

Not reached: /hotels/[id], /hotels/[id]/edit, /hotel-groups/[id] and sub-pages, /users/[id], /users/[id]/edit, /onboarding/review-queue as manager (not in this slice, refused as worker).

## 2. Element map (key elements, what they did)

**Login** (`/login`): email, password, Forgot password link (not used, sends email), Log in. Works for active accounts. Disabled account gets a message.

**Consent gate** (all roles, daily): text block (scrollable), Grant (goes through), Decline (not used, locks account). Grant works for worker, checker, edge-pending.

**Worker sidebar**: Dashboard, Job requests, Assignments, Rooms, Calendar plan, Attendance, Leaderboard, Settings. Header bell (notifications with count), Log out. Floating Orla button bottom-right on every page.

**Checker sidebar**: Dashboard, Job requests, Assignments, Calendar plan, Attendance, History, Leaderboard, Settings.

**Dashboard**: Upcoming schedule link, View payslips link, performance tiles, attendance bar, recent ratings list.

**Calendar**: Day / Week / Month tabs, Prev, Today, Next. All switched and rendered. Details links present on entries.

**Attendance**: All, Today, Last 7 days, This month, Still checked in (chips), Search, Status select, Previous/Next. Chips filter; Today shows no row for a placed shift (WSTAFF-15).

**Rooms (worker)**: Add (room number field), Edit (dialog "Change room number", Cancel, Save), Remove. Edit opened and cancelled only.

**Job requests**: Previous/Next, empty state.

**Work requests (/requests)**: Status select (All, Draft, Open, Partially filled, Filled, Cancelled, Expired), Previous/Next.

**Assignments/[id]**: Back link, Cancel, Check in. Not clicked.

**Notifications**: Mark all as read (not clicked), filter select All/Unread/Read, row click opens detail. Detail: Mark as read (not clicked).

**Leaderboard**: table with rank, worker, hotel, avg rating, completion rate, tier.

**Profile**: Edit profile (dialog First name, Last name, Phone, Save changes), Reset password (not used), Mark absence (dialog: Date, Type Sick/Vacation, Reason, not submitted), New request (payslip request dialog: period start/end, not submitted), Withdraw (consent, not used), Request export (not used).

**Settings**: Export my data (clicked, shows "Preparing your file…", completion not verified), Theme select (System/Light/Dark, not changed), Language select (Deutsch, English, اردو, العربية, Français, Українська; DE and AR switched, back to EN).

**Assistant (Orla)**: quick prompts (My payslips, My contract, My documents, My hours, My messages, My shifts, Upcoming shifts), History, Copy, New chat, Dictate a message, Send. One question sent.

## 3. Findings

Format: `id · screen · element · severity · category`. Repro, expected, actual, screenshot.

**WSTAFF-1** · consent gate (all roles) · notice text · high · copy (apple-review)
Same content as F-001 in `findings-raw.md` (mobile); confirmed on the web gate. Not new in substance, recorded for the web side.
- Repro: sign in as any role without today's consent; read the notice.
- Expected: complete notice.
- Actual: section 2 contains template placeholders `[Name / Funktion], [Anschrift], E-Mail: [datenschutz@…]`. Source: `backend/src/modules/consent/service.ts` line 63 (served to every client).
- Shot: `shots/web-staff/edge-edge-pending-consent.png`.

**WSTAFF-2** · consent gate · whole notice · medium · i18n / copy
- Repro: set UI language to English (default), sign in fresh.
- Expected: notice in the user's language, or at least consistent contact details.
- Actual: notice is German-only. Contact details differ: notice says `info@deepcleaninghub.de` and `+49 160 97044182`; footer says `info@fhm-hotelservice.de`. Notice footer says "Stand: Juni 2026".
- Shot: `shots/web-staff/edge-edge-pending-consent.png`.

**WSTAFF-3** · /hotels (also linked by API) · hotel list · medium · security
- Repro: sign in as worker w2101, open `/hotels`. Also `GET /api/v1/crm/hotels` in the same session.
- Expected: worker has no hotel list (sidebar hides Hotels for worker; `/hotels/new` refuses with "Only admins can create hotels").
- Actual: the page renders 3 hotels (names, city, timezone, status), and the API returns full records for them: `address`, `hotel_group_id`, `manager_user_id`, `accepting_jobs`. Scope is the worker's own group, so cross-group exposure was not seen. Field exposure (manager user id, street address) is beyond what a worker needs.
- Shot: `shots/web-staff/wdirect-hotels.png`.

**WSTAFF-4** · /requests (Work requests) · route · medium · security / flow
- Repro: worker and checker open `/requests` by URL (not in sidebar).
- Expected: decide whether staff should see staffing requests. The page itself says "Only managers and admins can create work requests" on `/requests/new`.
- Actual: both roles see open shifts with hotel, date, time and staffing counts for their group's hotels. Read-only, not a write path.
- Shot: `shots/web-staff/w-requests.png`, `shots/web-staff/chk-requests-checker.png`.

**WSTAFF-5** · checker History (/inspections) · "Details" link · high · flow
- Repro: sign in as checker chk211, open History, click Details on any scored row.
- Expected: details of that scored shift.
- Actual: navigates to `/assignments/<id>` and shows "This assignment was not found or could not be loaded." (API 403). Dead end for the checker's own scoring record.
- Shot: `shots/web-staff/chk-history-details-open.png`.

**WSTAFF-6** · /onboarding (worker complete, edge-pending under review) · status copy and upload controls · medium · copy / flow
- Repro: worker w2101 opens /onboarding; edge-pending opens /onboarding.
- Expected: state and instruction agree.
- Actual: worker sees "Your onboarding is complete. Welcome to the team!" followed by "Please upload all required documents…" and Upload buttons. edge-pending sees "Under Review… Your application is under review by your manager. Please upload all required documents" with Upload buttons still active.
- Shot: `shots/web-staff/edge-edge-pending-onboarding.png`, `shots/web-staff/wdirect-onboarding.png`.

**WSTAFF-7** · refusal pages · route refusals for worker · low · inconsistency / a11y
- Repro: worker opens /payslips, /inspections, /archive, /analytics, /housekeeping, /users, /hotels/new.
- Expected: one consistent refusal message in place.
- Actual: /payslips and /inspections render a blank page with no text (the shell and footer only). Other pages show different wording ("Only admins and managers can view users", "You do not have permission to view the review queue", "The room board is for managers", "Analytics are available to managers and admins"). Access is refused in each case.
- Shot: `shots/web-staff/w-payslips.png`, `shots/web-staff/wdirect-inspections.png`.

**WSTAFF-8** · dashboard, profile, notifications · date and time formats · low · i18n / inconsistency
- Repro: worker dashboard, profile, notifications in English.
- Expected: one date format consistent across screens (mobile was just fixed to one format).
- Actual: raw timestamps such as `12/20/2026, 4:38:22 AM`, `11/1/2026 – 11/30/2026`, and "Recent ratings" dates `12/20/2026` with no label. US order and AM/PM in an app whose Berlin timezone is the default.
- Shot: `shots/web-staff/w2101-dashboard.png`.

**WSTAFF-9** · dashboard and leaderboard · rating and completion numbers · medium · bug (to verify)
- Repro: worker w2101 dashboard; leaderboard as worker or checker.
- Expected: average rating and completion rate agree with the profile and history, and rating stays on the 0–100 scale used in History.
- Actual: dashboard says "Average rating 0.00" while "This month: average rating 88.80". Leaderboard shows average ratings 150 and 140 for some workers and "COMPLETION RATE 0%" for every row, while the dashboard shows 21 of 26 shifts completed. Checker dashboard similarly shows average rating 0.00 and "—" this month.
- Shot: `shots/web-staff/w-leaderboard.png`.

**WSTAFF-10** · settings (DE and AR) · untranslated strings · medium · i18n
- Repro: Settings → Language → Deutsch, then العربية.
- Expected: all visible text translated.
- Actual: sentence "To change your name, phone number or password, go to your profile." stays English in DE and AR. Theme options (System, Light, Dark) stay English in AR. Role value "Worker" stays English in AR.
- Shot: `shots/web-staff/w-settings-ar.png`, `shots/web-staff/w-settings-de.png`.

**WSTAFF-11** · Arabic layout · floating Orla button · low · a11y
- Repro: Settings in Arabic (RTL).
- Expected: floating button does not cover controls.
- Actual: the Orla floating button sits over the bottom-left settings and language avatar in the sidebar.
- Shot: `shots/web-staff/w-settings-ar.png`.

**WSTAFF-12** · assistant (Orla) · "upcoming shifts" answer · medium · bug (to verify)
- Repro: ask "Wann ist meine nächste Schicht?".
- Expected: a time for each shift, matching the calendar and work requests.
- Actual: answer lists Sat 26 Dec, Fri 25 Dec, Wed 23 Dec, Tue 22 Dec and Sun 20 Dec, each "time not set at Demo Isartor". Work requests for the same hotel show 07:00–15:00. Could be a data gap or wrong join; not checked against the DB.
- Shot: `shots/web-staff/w-assistant-answer.png`.

**WSTAFF-13** · attendance · "Today" filter · low · flow (to verify)
- Repro: worker, Attendance → Today.
- Expected: today's placed shift (Sun 20 Dec, Demo Isartor, shown on calendar) listed as Expected.
- Actual: "No attendance records found". "Expected" status exists as a filter but no row shows.
- Shot: `shots/web-staff/w-attendance-today.png`.

**WSTAFF-14** · /rooms for checker · route · low · inconsistency
- Repro: checker opens /rooms.
- Expected: Rooms is worker-only (sidebar comment in `frontend/components/layout/SidebarNav.tsx`).
- Actual: page renders with an empty "My rooms" list and "Logged today 0". Not a leak, just a route that should refuse.
- Shot: `shots/web-staff/chk-rooms.png`.

**WSTAFF-15** · worker dashboard · "View payslips" link · medium · flow
- Repro: worker dashboard, click "View payslips →".
- Expected: opens the worker's payslip view.
- Actual: lands on `/payslips`, a blank page with no message (WSTAFF-7). The sidebar also omits Payslips for worker. Dead end on the main screen.
- Shot: `shots/web-staff/w-payslips.png`.

**WSTAFF-16** · worker pages · background calls · low · bug
- Repro: worker opens leaderboard, calendar, hotel-groups.
- Actual: `GET /api/v1/crm/hotel-groups` returns 403 on several pages; /hotel-groups shows "Failed to load hotel groups. Please try again." instead of a refusal.
- Shot: `shots/web-staff/wdirect-hotel-groups.png`.

Note: names like "Demo Hanna Entwurf 90" and "Demo Mia Fiktiv 98" carry seed-generated suffixes. Treated as test data, not a defect.

## 4. Writes

Every production write made by this agent. All on demo accounts (`@demo-20261220.invalid`).

| When (approx.) | Screen | Record | Undo |
|---|---|---|---|
| 2026-12-20 ~04:38–04:41 local | Daily consent gate | Consent GRANTED, notice v1, for w2101 (decided 4:41:50) | Teardown removes (seeded user FK), or withdraw from profile |
| 2026-12-20 ~04:52 local | Daily consent gate | Consent GRANTED, notice v1, for chk211 (decided 4:52:54) | Same |
| 2026-12-20 (time not recorded) | Daily consent gate | Consent GRANTED, notice v1, for edge-pending | Same |
| 2026-12-20 | /settings (worker) | Language set to DE, then AR, then back to EN (profile preference, now EN) | Already restored to EN |
| 2026-12-20 | /settings (worker) | "Export my data" clicked, file generation started (download not confirmed) | Generated file only; nothing stored by the app beyond an audit trail |
| 2026-12-20 | /assistant (worker) | One chat message sent ("Wann ist meine nächste Schicht?") | Delete chat in assistant history if desired |

Opened and cancelled, no submit (no write): /rooms Edit, /profile Edit profile (worker and checker), Mark absence (worker), New payslip request (worker).

Not clicked (writes avoided): Remove room, Add room, Mark all as read, Mark as read on a notification, Withdraw consent, Request export, Reset password.

## 5. Not exercised

| Item | Why |
|---|---|
| Forgot password, Reset password (/forgot-password, profile) | Sends email. |
| Request export (profile) | Possibly emails the export. |
| Withdraw consent (profile) | Changes consent state. |
| Mark absence (submit), New payslip request (create) | Writes; payslip fulfilment emails. |
| Add, Remove room; Start/Finish room | Writes; Start/Finish is not a web feature. |
| Accept a job request | No open job request existed for the worker or checker. |
| Record an inspection | Not a web feature (see Web/app notes). |
| Mark all as read; notification Mark as read | Changes notification state, which other agents may read. |
| Job request, work request, user, hotel detail pages | Not reached from these roles, or refused. |
| Export file contents | Download not opened, so completion is not verified. |
| Failed login and password-error copy | Not tested. |

## Web/app notes

For the web-vs-app comparison.

- **Rooms.** Web: "Log a finished room" by room number, plus Edit and Remove. No Start, Finish, Cancel or Do-not-disturb. Mobile worker `room/[id]` has Start, Finish, Cancel and Do not disturb. Web is not a full room flow.
- **Inspections.** Web checker: History only (read-only, with a broken Details link, WSTAFF-5). No inspection board, room check boxes, or Complete/Rework. Mobile checker has `/inspection/board` and `room/[roomDayId]`.
- **Navigation.** Web uses a sidebar. Mobile uses tabs (worker: Home, Rooms, Schedule, Attendance, Profile). Web has no Profile tab; it is reached from the avatar/Settings area. Notifications on web are only the header bell (no sidebar item); mobile has a Notifications screen reachable from home.
- **Calendar.** Web has Day/Week/Month. Mobile worker shows Schedule.
- **Payslips.** Web worker has no payslip page (blank, WSTAFF-7/15); payslip request is in profile. Mobile has `/hr` with requestPayslip.
- **Absence.** Web: Mark absence dialog in profile (Sick/Vacation). Mobile: calendar markAbsence and deleteAbsence.
- **Consent.** Web: full-page gate on each login day, plus Withdraw in profile. Mobile has `/consent`; not compared in depth.
- **Language.** Web offers six languages (Deutsch, English, اردو, العربية, Français, Українська) with Theme. Mobile language coverage not compared here.
- **Assistant.** Web Orla has quick prompts and history. Mobile `/assistant` exists; not compared in depth.
- **Job requests.** Web has the list only; accept not reachable here (no data). Mobile has job offer/offer screens.
- **Leaderboard.** Both show it; web shows completion rate (0% for all, WSTAFF-9).
- **Date format.** Web still mixes US formats and AM/PM (WSTAFF-8). Mobile was just aligned to one format (commit a839be95); the web was not.

## Counts
- Screens visited: about 30 web routes across worker, checker and edge accounts.
- Findings: 16 (high 2, medium 8, low 6; WSTAFF-1 is the web confirmation of F-001).

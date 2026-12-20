# Web vs app comparison, 2026-12-20 full traversal

Read-only comparison. Inputs: `inventory.md`, `agent-web-staff.md`, `agent-web-manager.md`, `agent-web-rm.md`, `agent-worker.md`, `agent-checker.md`, `agent-manager-shots.md`, `agent-manager-rm-shots.md`, `findings-index.md`. Where a report was unclear or contradicted, I checked `frontend/app/**/page.tsx`, `frontend/components/**` and `mobile/{worker,checker,manager}-app/src/app/**` directly. No code, data or production state was changed.

Method notes:
- Web is one product for all roles (`deepcleaninghub.de`). The three Expo apps are one product per audience: worker app (housekeepers), checker app (quality checkers), manager app (manager, RM, admin). Columns follow the brief, so the manager app column is the RM app too.
- "(src)" means verified in source only, not exercised live.
- Cells: ✓ present; — absent or refused by role; ≠ present but behaves or reads differently (see footnote); ? not verified.

## 1. Feature matrix

Columns: WW = Worker web, WA = Worker app, CW = Checker web, CA = Checker app, MW = Manager web, MA = Manager app, RW = RM web, RA = RM app.

### Auth and consent

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Sign-in, email and password | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Daily data-protection notice gate | ✓ | ✓ | ✓ | ✓ | ✓ | ? | ✓ | ? |
| Consent withdraw / consent screen | ✓ | ✓ | ✓ | ✓ (src) | ✓ | ? | ✓ | ? |
| Decline consent | ? | ? | ? | ? | ? | ? | ? | ? |
| Forgot / reset password | ✓ | ✓ | ✓ | ✓ | ✓ | ? | ✓ | ? |

### Home and dashboard

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Home or dashboard, today and upcoming | ✓ | ≠a | ✓ | ✓ | ✓ | ≠b | ✓ | ≠b |
| Overview tiles (completed, rating, present) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

### Calendar and placements

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Calendar or schedule view | ✓ | ✓ | ✓ | ✓ | ✓ | ≠c | ✓ | ≠c |
| Place a worker on a shift (calendar entry) | — | — | — | — | ✓ | ✓ (src) | ✓ | ✓ (src) |
| Mark staff absent / delete absence | ✓ | ✓ (src) | ? | — | ✓ | ✓ | ✓ | ? |
| Cancel or reassign a placement | ✓ | ? | ? | ? | ✓ | ? | ? | ? |

### Work requests, job requests (broadcasts), marketplace

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| See open job requests (broadcasts) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Accept a job request | ✓ | ≠d | ✓ | ✓ | — | — | — | — |
| Raise a job request (broadcast) | — | — | — | — | ✓ | ≠e | ✓ | ≠e |
| See work requests (staffing, not broadcast) | ≠f | — | ≠f | — | ✓ | ✓ | ✓ | ≠g |
| Create a work request | — | — | — | — | ✓ | ≠e | ✓ | ≠e |
| Cancel or publish a work request | — | — | — | — | ✓ | ? | ✓ | ? |

### Room board and housekeeping

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| My rooms list (worker) | ≠h | ✓ | — | — | ≠i | — | ≠i | — |
| Start, Finish, Cancel a room | ? (src) | ✓ | — | — | — | — | — | — |
| Do not disturb (room) | ? | ✓ | — | — | — | — | — | — |
| Log a room by typed number (no room list) | ✓ | ? | — | — | — | — | — | — |
| Manager room board (occupancy, assign cleaners, minutes) | — | — | — | — | ✓ | ≠j | ✓ | ≠k |
| Checker room inspection board (check rooms, Complete / Rework) | — | — | — | ✓ | — | — | — | — |
| Record a room inspection (score, photo) | — | — | ✓ (src) | ✓ | — | — | — | — |
| Rooms sent back for rework; fix them | ✓ (src) | ✓ | ? | ✓ | ? | ? | ? | ? |

### Inspections, quality, rework

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Inspection history (scored list) | — | — | ≠l | ✓ | ≠m | — | ≠m | — |
| Rework assignment (checker assigns) | ? | ✓ | ? | ✓ | ? | ? | ? | ? |
| Leaderboard | ≠n | ≠n | ≠n | ✓ | ≠o | ≠o | ≠o | ≠o |

### Attendance and check-in

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Attendance list | ≠p | ≠q | ✓ | ✓ | ✓ | ≠r | ✓ | ✓ |
| Check in / check out own shift | ✓ (src) | ✓ | ≠s | ? | ≠t | ? | ? | ? |
| Manager reviews an attendance record | — | — | ? | ? | ✓ | ? | ✓ | ? |

### Team, users, onboarding, review queue

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Team or users list (staff in scope) | — | — | — | — | ≠u | ≠u | ✓ | ≠u |
| Create a staff account | — | — | — | — | ✓ | ✓ | ✓ (manager accounts only) | ✓ (manager accounts only) |
| Edit user; change role | — | — | — | — | ✓ (role locked) | ? | ✓ | ? |
| Deactivate a user | — | — | — | — | ≠v | ? | ≠v | ? |
| Own onboarding and document upload | ✓ | ≠w | ✓ (src) | ✓ | ≠x | ≠w | ✓ | ? |
| Review queue (approve or reject new hires) | — | — | — | — | ✓ | ✓ | ✓ | ? |
| Contract view, create contract | ✓ (src) | ≠y | ? | ? | ✓ | ✓ | ✓ | ? |

### Documents, HR, payslips

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Documents screen (list, delete) | ? | ✓ | ? | ✓ | ? | ≠w | ? | ? |
| Request a payslip (own) | ✓ | ✓ (src) | ? | ✓ (src) | ✓ (src) | ? | ✓ (src) | ? |
| Payslip list for staff; mark fulfilled | — | — | — | — | ✓ | ≠z | ✓ | ≠z |

### Analytics, leaderboard, reports

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Leaderboard (ratings, completion) | ≠n | ≠n | ≠n | ✓ | ≠o | ≠o | ≠o | ≠o |
| Analytics dashboard | — | — | — | — | ≠aa | ≠aa | ≠aa | ≠aa |
| Team export (spreadsheet) | — | — | — | — | — (no UI call) | ✓ | — (no UI call) | ✓ |

### Notifications

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Notifications list and read state | ≠bb | ≠bb | ≠bb | ✓ | ≠bb | ✓ | ≠bb | ? |

### Orla assistant

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Orla chat, history, new chat | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Orla answers on today and upcoming shifts | ≠cc | ? | ? | ≠cc | ≠cc | ≠cc | ≠cc | ? |
| Quick chips match the role | ✓ | ✓ | ✓ | ✓ | ? | ≠dd | ? | ≠dd |

### Settings, profile, language, appearance

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Language choice (6 languages) | ✓ | ✓ | ✓ (src) | ? | ✓ | ✓ | ✓ (src) | ? |
| Appearance (system, light, dark) | ✓ | ✓ | ✓ (src) | ? | ✓ (src) | ✓ | ✓ (src) | ? |
| Edit own name or phone | ✓ | ? | ✓ (src) | ? | ✓ | ? | ✓ | ? |

### Privacy, data export, account deletion

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Privacy policy link in app | — | — | — | — | — | — | — | — |
| Export my data (own) | ✓ (src) | — | ✓ (src) | — | ✓ | ✓ | ✓ | ✓ |
| Delete own account (self-service) | — | — | — | — | — | — | — | — |
| Delete another staff account | — | — | — | — | ✓ (PENDING only) | ? | ✓ (PENDING only) | ? |

### Admin (hotels, groups, archive)

| Feature | WW | WA | CW | CA | MW | MA | RW | RA |
|---|---|---|---|---|---|---|---|---|
| Hotels list | ≠ee | — | ? | — | ✓ | ✓ | ✓ | ✓ |
| Hotel detail, blocklist | — | — | ? | ? | ✓ | ✓ (src) | ✓ | ✓ (src) |
| Create or edit hotel (admin only) | — | — | — | — | — | — | — | — |
| Hotel group view (billing) | — | — | — | — | ≠ff | ≠ff | ✓ | ✓ |
| Org chart (admin and RM) | — | — | — | — | — | ? | ✓ (src) | ✓ (src) |
| Archive (admin only) | — | — | — | — | — | — | — | — |

### Footnotes

- **a** Worker app Home and Schedule list upcoming shifts latest first, and today's shift can be missing (`findings-index.md` APPLE-W1, `agent-worker.md` W-R18). The web worker dashboard was not reported with this fault.
- **b** Manager and RM app Home: hotel card has no name when collapsed, TOMORROW shows only a count (`agent-manager-shots.md` MA-5, MA-6; `agent-manager-rm-shots.md` RM-A3).
- **c** Calendar shows "Nothing scheduled" on 20 Dec for RM while Home shows 31 scheduled. The screen loads one page of 100 entries and never pages (`mobile/shared/src/lib/api.ts:756-759`, `calendar.tsx:137`). Any manager with more than 100 placements in the six-week grid is affected (`agent-manager-rm-shots.md` RM-A1, CAL-1).
- **d** Worker app marketplace cards show raw "cleaner", no visible Apply action, and no flag for an overlap with the worker's own shift (`agent-worker.md` W-R27, W-R28, W-R29).
- **e** Manager and RM app request forms: the Hotels field opens with nothing selected (`agent-manager-shots.md` MA-14; `agent-manager-rm-shots.md` RM-A9). The web form lets the user pick a hotel. Web RM sees the same list.
- **f** Web exposes the work requests page (`/requests`) to worker and checker by direct URL. The sidebar hides it, and the page says only managers can create requests (`agent-web-staff.md` WSTAFF-4). The app has no equivalent screen for these roles. This is a web exposure, not a parity gap.
- **g** RM app work-requests rows show hotel names only on the list. Hotel-scoped views lack a label (`agent-manager-rm-shots.md` RM-A14).
- **h** Web worker `/rooms` shows the live board (`LiveRoomBoard`, `frontend/app/(protected)/rooms/page.tsx:56-62`) and a typed log. The web worker run saw only the typed log (`agent-web-staff.md`).
- **i** Web `/rooms` renders for manager and RM by URL, though it is worker-only in the sidebar (`agent-web-manager.md` WM-14; `agent-web-rm.md` RM-NAV-1). Checker web `/rooms` also renders (WSTAFF-14).
- **j** Manager app board: "Select rooms", "Same rooms as the day before", floor minutes (`agent-manager-shots.md`, `34-housekeeping.png`). Copy-from-previous-day, occupancy and room import are in the code (`inventory.md`) but were not seen on screen.
- **k** RM app: a second "Choose a hotel" row is shown and the board was never reached (`agent-manager-rm-shots.md` RM-A4).
- **l** Checker web History: the Details link goes to a "not found" page, API 403 (`agent-web-staff.md` WSTAFF-5). The app's history list was not opened.
- **m** Manager and RM web `/inspections` renders scores by URL. The sidebar hides it (`agent-web-manager.md` WM-14; `agent-web-rm.md` RM-NAV-1).
- **n** Web and worker app leaderboards show ratings and completion that disagree: 0% completion for every row, ratings over 100 on web (`agent-web-staff.md` WSTAFF-9). The app shows colleagues' names and ratings, and the rating scale is unclear (`agent-worker.md` W-R19, W-R24).
- **o** Manager and RM leaderboards: zero rows on web (`agent-web-manager.md` WM-16; `agent-web-rm.md` RM-LB-1, high). On the app, top-10 averages disagree with Analytics, and rows carry no hotel (`agent-manager-shots.md` MA-10; `agent-manager-rm-shots.md` RM-A5, RM-A12).
- **p** Web worker "Today" attendance filter shows nothing for a placed shift (`agent-web-staff.md` WSTAFF-13). The worker app's Last-30-days figure wraps onto two lines (W-R21).
- **q** Worker app attendance: summary figure wraps (`agent-worker.md` W-R21).
- **r** Manager app attendance shows 12-hour times in one screen and 24-hour in another (`agent-manager-shots.md` MA-15).
- **s** Checker web sees "Start shift" and "Complete", not "Check in" and "Check out" (`frontend/app/(protected)/assignments/[id]/page.tsx:481-490`, role-based labels). Not verified live.
- **t** Manager web "Start shift" is enabled on a future shift (`agent-web-manager.md` WM-13).
- **u** Team lists are group-wide on web (`agent-web-manager.md` WM-11, owner decision). The manager app's 37-person list for one hotel is also group-wide, but has no hotel column, so scope cannot be read from the screen (`agent-manager-shots.md` MA-19; `agent-manager-rm-shots.md` RM-A6).
- **v** Deactivate shown on active users to manager and RM. The gate says PENDING only, and the server check is not verified (`agent-web-manager.md` WM-11; `agent-web-rm.md` RM-UI-1).
- **w** Active-employee onboarding and document banner: an ACTIVE worker or manager is told six documents are missing, including ID and passport (`agent-worker.md` W-R1, `agent-manager-shots.md` MA-27). Web's "complete" onboarding still shows upload prompts (`agent-web-staff.md` WSTAFF-6).
- **x** Web manager's own onboarding shows the worker checklist (`agent-web-manager.md` section 1).
- **y** Worker app HR says "No Active Contract" for an ACTIVE employee (`agent-worker.md` W-R2, high).
- **z** Payslip rows show raw cuid ids, no employee name, and enum statuses (`agent-manager-shots.md` MA-11; `agent-manager-rm-shots.md` RM-A10, high). Web payslip list was checked as a list only.
- **aa** Home and Analytics disagree on open requests (6 vs 0), and Analytics buckets do not add up (`agent-manager-shots.md` MA-9; `agent-manager-rm-shots.md` RM-A2; `agent-web-rm.md` RM-ANA-1).
- **bb** Timestamps mix US and European formats on every surface (`agent-web-staff.md` WSTAFF-8; `agent-worker.md` W-R3, W-R30; `agent-web-manager.md` WM-4).
- **cc** Orla gives wrong or incomplete answers to "who is working today" and "upcoming shifts" (`agent-web-manager.md` WM-1; `agent-web-staff.md` WSTAFF-12; `agent-web-rm.md` RM-ORLA-1; `agent-checker.md` CK-3; `agent-manager-shots.md` MA-ORLA-1).
- **dd** Manager and RM app Orla chips are the worker chips (`agent-manager-shots.md` MA-23; `agent-manager-rm-shots.md` RM-A11).
- **ee** Worker web `/hotels` renders three hotels with addresses and manager IDs (`agent-web-staff.md` WSTAFF-3). The worker app has no hotels screen.
- **ff** Hotel group billing info is visible to managers on web (`agent-web-manager.md` WM-10). The app's group screen does not render it, but the API response includes `billing_info` (`agent-manager-shots.md` MA-20; `findings-index.md` SR-9).

## 2. App lacks (present on web)

Each item says whether the app's absence was confirmed or only not seen.

| # | Role | What web has | Evidence | Matters for daily work? |
|---|---|---|---|---|
| 1 | Worker, checker | Export my data (own), from settings and profile | `frontend/app/(protected)/settings/page.tsx:87`, `frontend/app/(protected)/profile/page.tsx:143`. No export call site in `mobile/worker-app/src` or `mobile/checker-app/src`; the key exists only in locale files | Not daily work. Data-rights and App Review relevance (see priority 8) |
| 2 | Worker | Log, edit or remove a room by typed number when there is no room list | `frontend/app/(protected)/rooms/page.tsx:59` ("the typed log stays for hotels with no room list yet"); `agent-web-staff.md` | Yes, for hotels without a room list. App: not confirmed absent, `rooms.tsx` was not checked for an add action |
| 3 | Manager, RM | Edit a staff member's name, phone, skills and active flag from the user page | `agent-web-manager.md` section 2 (user edit form); `agent-web-rm.md` | Medium. App `team/[id].tsx` was not captured, so ? |
| 4 | Manager, RM | Room setup: paste or import room list, remove a room from the board, default minutes | `agent-web-manager.md` section 2 (Room setup tab) | Medium, during onboarding of a hotel. App has `importRooms` and `setRoomMinutes` in code (`inventory.md`), but the screen was not seen (?) |
| 5 | Manager, RM | Calendar month view with a Daily Shift Summary edit | `agent-web-manager.md` section 2 | Low to medium. App calendar month view not verified (?) |
| 6 | Admin | Hotel group edit | `frontend/app/(protected)/hotel-groups/[id]/edit/page.tsx`. The app has only `admin/hotel-groups/new.tsx` | Low, admin only |

## 3. Web lacks (present in app)

| # | Role | What app has | Evidence | Matters for daily work? |
|---|---|---|---|---|
| 1 | Checker | Room inspection board: rooms to check, check boxes, Complete or Rework, a room picker | `mobile/checker-app/src/app/inspection/board.tsx`, `select-room.tsx`, `select-worker.tsx`, `room/[roomDayId].tsx`. Web has only a per-room scoring form on the assignment page (`frontend/app/(protected)/assignments/[id]/page.tsx:516`, `:1039-1066`) and a History list | High. This is the checker's daily flow. The app board showed "Nothing is waiting" in the run, and the room flow was not completed (`agent-checker.md` CK-7) |
| 2 | Checker | Rework assignment screen | `mobile/checker-app/src/app/verification/[id].tsx`. Web: not verified (?) | Medium |
| 3 | Manager | Team export (spreadsheet) | `mobile/manager-app/src/app/reports.tsx:136` (`exportTeam`). Web: `frontend/lib/api.ts` has `exportTeam`, but no page or component calls it (grep of `frontend/app` and `frontend/components`) | Medium. Used for team data at month end |
| 4 | Worker | Do not disturb on a room | `mobile/worker-app/src/app/room/[id].tsx` (agent-worker: "Do not disturb"). Web: not found by grep, so ? | Medium. Stops a room being assigned when a guest asks not to be disturbed |
| 5 | Worker | Cancel a room after Start | `room/[id].tsx` (Cancel). Web: `LiveRoomBoard` has Undo (`frontend/components/rooms/LiveRoomBoard.tsx:208`), so probably present, live check needed | Low |
| 6 | Manager | Mark absence from the calendar | Both have it. Not a gap. Listed here only because the web absence path is in the calendar page (`frontend/app/(protected)/calendar/page.tsx`) and was not reviewed at the same depth | Not a gap |

## 4. Same feature, different rule or wording

Each row says what differs and where. Rows marked "same rule" are cases where the two surfaces agree on the rule but show it differently.

| # | Feature | Web | App | Evidence |
|---|---|---|---|---|
| 1 | Worker sees the hotel list | Web worker `/hotels` renders 3 hotels with addresses and manager IDs | Worker app has no hotels screen | `agent-web-staff.md` WSTAFF-3 |
| 2 | Worker or checker sees work requests (staffing) | Web `/requests` open to both by URL, read-only | No equivalent in app | `agent-web-staff.md` WSTAFF-4 |
| 3 | Checker sees rooms | Web `/rooms` renders "My rooms" (empty) for checker | No rooms screen for checker in app | `agent-web-staff.md` WSTAFF-14 |
| 4 | Worker opens payslips | Web dashboard link "View payslips" goes to a blank page for worker | App `hr.tsx` works | `agent-web-staff.md` WSTAFF-15, WSTAFF-7 |
| 5 | Checker History details | Web: "Details" goes to not found (API 403) | App `history.tsx` not opened | `agent-web-staff.md` WSTAFF-5 |
| 6 | Checker starts or completes a shift | Web labels "Start shift" and "Complete" | Worker app "Check in" and "Check out" | `frontend/app/(protected)/assignments/[id]/page.tsx:481-490` |
| 7 | Hotel group billing info | Web manager sees it on the group page | App renders the group page without it, but the API returns `billing_info` | `agent-web-manager.md` WM-10; `agent-manager-shots.md` MA-20 |
| 8 | Team scope | Web manager sees the whole group (owner decision needed) | App shows 37 people for one hotel manager, the same group-wide scope, with no hotel column | `agent-web-manager.md` WM-11; `agent-manager-shots.md` MA-19 |
| 9 | Deactivate a user | Web: shown on active users to manager and RM; gate says PENDING only | App: not verified | `agent-web-rm.md` RM-UI-1 |
| 10 | Login error text | Web: not compared | Manager app shows raw "Request body validation failed" (empty submit, and the text stays after typing). Checker app shows a translated "Email and password are required." | `agent-manager-shots.md` MA-3; `agent-checker.md` CK-6 |
| 11 | Role labels in lists | Web work-request POSITION column shows raw "checker", "cleaner" | App worker marketplace and manager work requests show raw "cleaner", "checker" | `agent-web-manager.md` WM-5; `agent-worker.md` W-R27; `agent-manager-shots.md` MA-12 |
| 12 | Date formats (same kind of value) | Web: `12/20/2026, 4:38:22 AM` (US order, AM/PM) on dashboard and profile; `26/12/2026` on calendar; ISO `2026-12-29` on work request detail | App: `22 Aug 2026` (My details), `12/20/26, 5:02 AM` (notifications, US), `20/12/2026, 5:03:43 AM` (consent, DMY) | `agent-web-manager.md` WM-4; `agent-web-staff.md` WSTAFF-8; `agent-worker.md` W-R3 |
| 13 | Time format | Web attendance: 24h | Manager app: `12:08 AM` on assignments, `07:00` 24h on attendance | `agent-manager-shots.md` MA-15 |
| 14 | Terminology: staffing | Web: "Work requests" (/requests), "Job requests" (/requests/broadcasts), "Calendar plan placements" | App: "Work requests", "Job Marketplace" (worker), "New job request" (manager); calendar is "Schedule" (worker), "Calendar plan" (manager) | `agent-web-manager.md` WM-12; `agent-manager-shots.md` MA-22 |
| 15 | Orla, role-specific chips | Web: role chips (checker chips include "My inspections") | Manager and RM app: worker chips ("My payslips", "My contract"). Web manager and RM chips not checked | `agent-manager-shots.md` MA-23; `agent-manager-rm-shots.md` RM-A11; `agent-checker.md` |
| 16 | Consent decision wording | Web: "Grant" under an English UI with German legal text | Worker app: "Grant" and "Decline", German legal text, with "Grant" landing on a settings screen, not home (W-003) | `agent-worker.md` W-002, W-003, W-005; `agent-web-staff.md` WSTAFF-2 |
| 17 | Documents banner for an ACTIVE employee | Web: onboarding "complete" with upload prompts | App: "Missing required documents", six items | `agent-web-staff.md` WSTAFF-6; `agent-worker.md` W-R1 |
| 18 | Leaderboard completion rate | Web: 0% on every row (worker, checker); zero rows (manager, RM) | App worker: "23 ratings · 100% completion" on rank 1 and "—" on ranks 2–9 | `agent-web-staff.md` WSTAFF-9; `agent-worker.md` W-R23, W-R25 |
| 19 | Home rating tile | Web: not compared | Worker app: "85.5" with no unit; leaderboard uses stars; notifications say "out of 100" | `agent-worker.md` W-R19 |

## 5. Recommended parity priorities

Ranked by impact on the real users: housekeepers mid-shift on phones, and managers at a front desk. The web and app items are shared defects, so each fix covers both surfaces where the shared code is the cause.

1. **Worker app: today's shift is missing from Home and the upcoming list runs furthest-first.** Home uses `limit: 5` against `day desc`, so a housekeeper can open Home and not see today's shift. Source: `findings-index.md` APPLE-W1, `agent-worker.md` W-R18. Affects every worker on every shift.
2. **Consent notice: placeholders, German-only text, shown on web and in every app at sign-in.** Contact placeholders (`[Name / Funktion]`, `[datenschutz@…]`) and German text under an English UI, for every user, every day (`findings-index.md` F-001, WSTAFF-1, WSTAFF-2, W-002, CK-5; source `backend/src/modules/consent/service.ts:63`). Also an App Review risk (APPLE-3). Needs a DPO decision, so it stays with the owner.
3. **Active staff told documents are missing, and HR says "No Active Contract" for an active employee.** Worker app and manager app show the six-item "Missing required documents" banner to ACTIVE users (W-DOC, W-R1, MA-27). Worker app HR says "No Active Contract" (W-R2, high). Both confuse and alarm the user, and a reviewer will read them as errors.
4. **Manager calendar shows "Nothing scheduled" for busy hotels, and the list stops at 100 entries.** RM sees nothing for today while Home shows 31. Cause: one page of 100, never paged (`mobile/shared/src/lib/api.ts:756-759`, `calendar.tsx:137`). Front-desk managers rely on this screen (CAL-1, RM-A1).
5. **Orla gives the wrong day and includes cancelled shifts on all surfaces.** "Who is working today" lists future shifts and a cancelled one (WM-1, MA-ORLA-1), the RM count is refused (RM-ORLA-1), the worker's upcoming shifts are wrong (WSTAFF-12), and the checker app says a hotel has no room list when it does (CK-3). Front-desk managers use Orla for exactly this question.
6. **Web dead ends and exposures for staff: payslips blank, History details broken, hotels and work requests visible to workers.** `/payslips` shows a blank page for a worker (WSTAFF-15), checker History "Details" is a dead end (WSTAFF-5), and workers can open `/hotels` and `/requests` by URL (WSTAFF-3, WSTAFF-4). Fix the gates and the dead ends, then show a clear refusal.
7. **Checker app: the room flow needs a hands-on check before release.** Tapping a worker card did nothing in two attempts (CK-2, unverified, may be a test-tool artifact). The board link says "room picker" and opens a worker picker (CK-1). Verify CK-2 by hand, then fix the copy. The checker app's app-side score label may also disagree with the stored outcome (CK-6). Unfixed, a checker on a phone can stall on the first room.
8. **Data rights and App Review: export my data for worker and checker apps, a privacy policy link in every app, and self-service account deletion.** No privacy link in any app or on the web login (grep), no export call site in the worker and checker apps, and no account deletion for the user (APPLE-1, APPLE-2, `findings-index.md`). Not daily work, but it blocks App Review. If a submission is pending, move this to first.

Not in the top 8, but flagged: leaderboard zeros and mismatched averages (WSTAFF-9, WM-16, RM-LB-1, MA-10), team-list scope (WM-11, owner decision), and date formats (WSTAFF-8, WM-4, W-R3).

## 6. Corrections to the source reports

These were checked in source. The web-staff report is wrong on two points, and the matrix uses the corrected view.

- **"Web has no inspection-recording screen"** (`agent-web-staff.md`, Web/app notes, "Inspections"). Refuted for recording: the assignment page lets an admin or checker record a per-room inspection with a room picker, score and photo (`frontend/app/(protected)/assignments/[id]/page.tsx:516`, `:1039-1066`, posts to `/quality/inspections`). The web still has no inspection board (the matrix cell for checker web board is `—`). Not exercised live (marked "src").
- **"Start/Finish does not exist on web"** (`agent-web-staff.md`, Rooms). Contradicted by source: the worker's web `/rooms` renders `LiveRoomBoard` with Start, Finish and Undo (`frontend/app/(protected)/rooms/page.tsx:56-62`, `frontend/components/rooms/LiveRoomBoard.tsx:24`, `:162-208`). The web worker run did not see it, most likely because no room was assigned at the time. Marked "? (src)" in the matrix; needs a live check with a room given to a worker.

Other leads in the source reports were not re-checked here: F-002 (`role === "CHECKER"` on broadcasts) is refuted by `agent-web-manager.md` WM-18.

## 7. Could not verify

Marked "?" in the matrix. Main gaps:
- Manager app profile, team detail (`team/[id]`), request detail, assignment detail, attendance detail, onboarding: captured as Home or not captured.
- RM app: notifications, consent gate, documents, onboarding, most detail screens.
- Checker app: attendance, shift check-in, history list, language and settings beyond the first screens.
- Worker app: profile-details edit, document delete, "Add room".
- Web: checker onboarding and documents; manager and RM Orla chips; web Do not disturb (not found by grep).
- Decline consent (no account was refused on purpose).
- Deactivate server check (RM-UI-1).

# Manager app screenshot review (build 1.0.5 (6)), 2026-12-20

Scope: static review of the captured images in `shots/manager/`, checked against route files in `mobile/manager-app/src/app/` and `mobile/shared/`. No simulator runs, no code edits, no writes to the system. Account for the capture set: `mgr12@demo-20261220.invalid` (Demo Emma Entwurf 28, scope Demo Alsterhof). Two shots (11-now.png, 12-login.png era) are not mgr12; see Capture gaps.

Already-known IDs are marked "seen again" and not re-described.

## Coverage (route → shot → what it showed)

| Route (file) | Shot | What it showed | Verdict |
|---|---|---|---|
| login (`(auth)/login.tsx`) | 12-login.png | Empty sign-in, English copy, Sign in button | Visited |
| login | 13-after-login.png | Empty submit: raw "Request body validation failed" | Visited, MA-3 confirmed |
| login | 14-after-login.png | Email and password typed; the raw error is still shown | Visited, MA-3 stale-error confirmed |
| `/` index (`index.tsx`) | 15-after-login.png | Home behind iOS "Save Password?" sheet (system UI, not app) | Visited, sheet only |
| `(app)/index.tsx` Home | 11-now.png | App Review demo account (Alex Demo, Sam Demo), not mgr12 | Visited, wrong account for mgr12 |
| Home | 20-home.png | mgr12 home: 7/10 present, 10 scheduled, "Show all (10)", "Off today" card under Orla | Visited |
| Calendar plan (`calendar.tsx`) | 21-calendar.png | Demo Alsterhof shift list, Placements, Mark absence, Daily Shift Summary | Visited |
| Users (`team.tsx`) | 22-team.png | Manager 1, checkers 4, workers 32, Filters, New user | Visited |
| Attendance (`attendance.tsx`) | 23-attendance.png | Last 7 days, Still checked in 0, Late 5, Absent 0 | Visited |
| More (`more.tsx`) | 24-more.png | Profile card, search, Assignments, Attendance, Room board, Work requests, Review Queue, Payslip Requests, Docs | Visited |
| Profile (`profile.tsx`) | 25-profile.png | Onboarding card (Job title Demo, ACTIVE, Aug 22 2026), appearance, language | Visited |
| Reports (`reports.tsx`) | 26-reports.png | Type Attendance, Last 30 days, XLSX, Export my data, Your data | Visited |
| Work requests (`requests.tsx`) | 27-requests.png | 5 requests, Filters, New request, New job request | Visited |
| New request (`requests/new.tsx`) | 28-requests-new.png | Work request form (Hotels empty, Role Worker) | Visited |
| New job request (`requests/new-broadcast.tsx`) | 29-requests-new-broadcast.png | Broadcast form, Skills "CLEANER" | Visited (title differs from route name) |
| Assignments (`assignments.tsx`) | 30-assignments.png | Filter chips, worker rows, 12:08 AM check-in | Visited |
| Review Queue (`review-queue.tsx`) | 31-review-queue.png | One PENDING item, Approve, Reject | Visited |
| Hotels (`hotels.tsx`) | 32-hotels.png | Demo Alsterhof, Hamburg, Active | Visited, correct scope |
| Hotel groups (`hotel-groups.tsx`) | 33-hotel-groups.png | Demo Nord (Hamburg), RM "Demo Mia Muster 2", one hotel listed | Visited, reachable by manager |
| Room board (`housekeeping.tsx`) | 34-housekeeping.png | Who is cleaning what (9 people, 24 rooms), filters, Select rooms, Same rooms as the day before, 1. OG | Visited |
| Payslip Requests (`payslips.tsx`) | 35-payslips.png | 9 rows: cuid ids, REQUESTED/FULFILLED | Visited |
| Analytics (`analytics.tsx`) | 36-analytics.png | 6 open requests, 733 shifts, 553 completed, avg rating 84.9 | Visited |
| Leaderboard (`leaderboard.tsx`) | 37-leaderboard.png | Top 10, Elite, completed/avg rating | Visited |
| Documents (`documents.tsx`) | 38-documents.png | Missing 6 documents for an ACTIVE manager; upload buttons | Visited (seen again: W-DOC/W-R1) |
| Notifications (`notifications.tsx`) | 39-notifications.png | "No notifications." | Visited |
| Onboarding (`onboarding.tsx`) | 40-onboarding.png | Shows Home (Demo Alsterhof expanded), not onboarding | Capture gap, see below |
| Assistant (`assistant.tsx`) | 41-assistant.png | Orla empty chat, worker-style quick chips | Visited |
| Settings (`settings.tsx`) | 42-settings.png | Lands on Profile | Intended redirect (`settings.tsx:1-13`) |
| New user (`team/new.tsx`) | 43-team-new.png | New user form: Role Worker, name, email, phone, temp password, Hotels Select | Visited; not submitted (sends email) |
| Admin archive (`admin/archive.tsx`) | 44-admin-archive.png | Lands on Home | Intended redirect for non-admin (`archive.tsx:55-58, 84`) |

Not captured: `admin/hotels/new`, `admin/hotel-groups/new`, `team/[id]`, `team/contract`, `hotel/[id]`, `request/[id]`, `assignment/[id]`, `attendance/[id]`, `org-chart/[id]`, `notification/[id]`, `wrong-app`, `hotel` tab. See Capture gaps.

## Element map

- **Login** (`login.tsx`): title "Hotel CRM Manager" (`:~50`), subtitle "Sign in with your work email.", label Email, label Password, button Sign in. Strings hard-coded at `login.tsx:57, 62, 75, 86` (MA-2).
- **Home** (`index.tsx` / `(app)/index.tsx`): bell with badge (top right), "Hotels" pill, section "TODAY ACROSS YOUR HOTELS", present card (x/y, progress, Absent, Open requests), hotel card (Scheduled / Checked In / Not yet in pills, names, phones, Show all), "Off today" card, TOMORROW card, THIS WEEK AT A GLANCE grid, Orla button (bottom right), tab bar (Home, Calendar plan, Users, More, Profile).
- **Calendar plan**: Placements, Mark absence, section "DEMO ALSTERHOF" with Daily Shift Summary, shift rows with status pills (Confirmed, In progress).
- **Users**: Filters, New user, role groups (Manager, Checker, Worker) with count, person rows with initials, dot, email, chevron.
- **Attendance**: Today / Last 7 days / This month segmented control, three KPI tiles (Still checked in, Late, Absent), search "Name or hotel", Filters, day groups with rows (In/Out, Earned, rooms).
- **More**: profile card (to Profile), Search, tiles Assignments, Attendance, Room board, Work requests; sections ASSIGNMENTS (Review Queue), USERS (Payslip Requests, Docs).
- **Profile**: profile card, onboarding card, Appearance radio (Match device, Light, Dark), Language (Deutsch first), below fold not captured.
- **Reports**: Back, Type / Date / Format pickers, date range text, Export my data button, "Your data" explainer, secondary export row "Your shifts, attendance, absences and rooms, as a spreadsheet".
- **Work requests**: Back, Filters, New request, New job request; rows with title, hotel, n/m, status pill.
- **New work request**: Back, Hotels select, Role select (Worker), Position, Workers needed, Date, Start, End; below fold: publish/draft (not captured).
- **New job request**: Back, Hotels select, Date, Start, End, Hourly rate, Skills select (CLEANER), Workers needed.
- **Assignments**: Back, search, chips All / Confirmed / In progress / Completed (scroll), rows with initials, name, hotel, date, status.
- **Review Queue**: Back, card (name, subtitle, PENDING), Approve, Reject.
- **Hotels**: Back, one card (name, city, Active). No chevron or other affordance visible.
- **Hotel groups**: Back, group card (name, Active, RM name, nested hotel card). Read-only per file comment.
- **Room board**: Back, date stepper (Sun, Dec 20), per-person progress card, status chips (All, To clean, Being cleaned, To check), Select rooms, Same rooms as the day before, floor summary "1. OG", "Set all on 1. OG" (clipped).
- **Payslip Requests**: Back, rows with period, cuid, status pill.
- **Analytics**: Back, Hotels pill, eight KPI tiles, operational bars (on-time, quality pass).
- **Leaderboard**: Back, Hotels pill, ranked rows with Elite pill.
- **Documents**: Back, missing-list card, Take photo / Choose photo / Choose file, empty state.
- **Notifications**: Back, empty card.
- **Assistant**: Back, History, Share (greyed), New chat, chip grid (Who's on today, Who has clocked in, Who's off, My payslips, My contract, My documents, My hours, My messages), input with mic and send.
- **Profile (via Settings redirect)**: as Profile above.
- **New user**: Back, Role select (Worker), First/Last name, Email, Phone, Temporary password, Hotels select, Skills.

## Findings

Severity: high / medium / low. Categories: bug, inconsistency, flow, security, copy, i18n, a11y.

**MA-2 · Login · Email, Password, Sign in, subtitle · expected: translated like the rest of the app (`de` catalogue exists) · actual: hard-coded English at `(auth)/login.tsx:57, 62, 75, 86` · medium · i18n · shot 12-login.png**

**MA-3 · Login · error text · expected: a friendly, translated message; error clears when the user edits · actual: raw server text "Request body validation failed" on empty submit (13-after-login.png), and the same text is still shown after email and password are typed (14-after-login.png) · medium · bug/copy · shot 13-after-login.png, 14-after-login.png**

**MA-5 · Home · TOMORROW card · expected: names of tomorrow's staff, as TODAY shows them · actual: only a "Scheduled: 2" pill, no names, so the card reads as empty · medium · bug · shot 11-now.png (App Review account, see Capture gaps)**

**MA-6 · Home · hotel card header · expected: the hotel name is visible on the card for a one-hotel manager · actual: collapsed card has no hotel name (20-home.png, 15-after-login.png); the name appears only once expanded, as "▾ Demo Alsterhof" (40-onboarding.png, 44-admin-archive.png) · medium · inconsistency · shot 20-home.png**

**MA-7 · Home · "TODAY ACROSS YOUR HOTELS" heading and "Hotels" pill · expected: singular wording for a manager with one hotel · actual: plural group wording · low · copy · shot 20-home.png**

**MA-8 · Home · "Off today: 2" card · expected: text readable · actual: the Orla button covers the end of the names ("Demo Ana Beispiel 34, Dem…") · medium · flow (seen again: W-R20 class) · shot 20-home.png**

**MA-9 · Analytics · "Open requests" tile · expected: the same number as the Work requests list and the Home "Open requests" count for this hotel · actual: 6 here; the Work requests list (27-requests.png) shows 2 Open; Home shows 0 · medium · bug (wrong count) · shot 36-analytics.png**

**MA-10 · Analytics vs Leaderboard · average rating · expected: consistent average · actual: "Average rating 84.9" (36-analytics.png) while the leaderboard's top 10 are 90.5 to 93.8 (37-leaderboard.png). The leaderboard is a top-10 slice, so the gap may be legitimate, but neither screen states its basis (live vs stored aggregate, which hotel, which period) · medium · bug (T4 class: WSTAFF-9, WM-16) · shot 36, 37**

**MA-11 · Payslip Requests · each row · expected: employee name and period, human status · actual: subtitle is a raw cuid (e.g. cmxv12ugd006i13n8iaxallv7), no employee name, statuses REQUESTED / FULFILLED in upper-case enum style · high · bug (raw ids, and the manager cannot tell whose payslip it is) · shot 35-payslips.png**

**MA-12 · Work requests · titles "checker", "cleaner" · expected: translated role labels, as commit d1b61dc9 ("translated role labels") intends · actual: lower-case raw enum values as titles · medium · i18n · shot 27-requests.png**

**MA-13 · New job request · Skills field · expected: same label as the list · actual: "CLEANER" (upper-case enum) here, "cleaner" on the list (27) · low · inconsistency · shot 29-requests-new-broadcast.png**

**MA-14 · New work request / New job request · Hotels field · expected: a one-hotel manager has Demo Alsterhof preselected or the only option · actual: "Select" placeholder with nothing chosen · medium · flow · shot 28-requests-new.png, 29**

**MA-15 · Assignments vs Attendance · time format · expected: one time format across screens · actual: "Checked in: 12:08 AM" (30-assignments.png) against 24-hour "In: 07:00 · Out: 14:40" (23-attendance.png) · medium · inconsistency (seen again in part: WSTAFF-8, WM-4, W-R3 class) · shot 30-assignments.png**

**MA-16 · Assignments vs Work requests · "Cancelled" badge · expected: same colour for the same status · actual: amber on Assignments (30), grey on Work requests (27) · low · inconsistency · shot 30, 27**

**MA-17 · Review Queue · item subtitle and buttons · expected: enough context to approve: what is requested, for which role or date · actual: subtitle reads only "Demo" (unlabelled), status "PENDING" in upper-case enum, Approve and Reject with no description of what is approved · medium · copy/flow · shot 31-review-queue.png**

**MA-18 · Reports · date range and subtitle · expected: localised date, and one clear export scope · actual: "2026-11-20 – 2026-12-20" in ISO form (seen again: CR-1/W-R3 date sprawl); subtitle says "Export team data" while the lower section exports the user's own data, on the same screen (related to F-003) · medium · copy/i18n · shot 26-reports.png**

**MA-19 · Users · list scope · expected: the manager sees the people of Demo Alsterhof only · actual: 37 people (1 manager, 4 checkers, 32 workers) with no hotel column, so scope cannot be confirmed from the screen; the earlier Home list shows only 10 for this hotel · medium · security (verify; WM-11 class) · shot 22-team.png**

**MA-20 · Hotel groups · group card · expected: a one-hotel manager sees their own hotel; the group's regional manager is labelled · actual: group name "Demo Nord (Hamburg)", an unlabelled name "Demo Mia Muster 2" under it, and the one hotel. The screen has no role gate (`hotel-groups.tsx` has no admit or redirect; only the create and edit buttons are admin-gated at `hotel-groups.tsx:75-77`). Backend writes are `requireRole('admin')` (`backend/src/modules/crm/routes.ts:75-85`); the GET gate was not found in the grep · medium · security (WM-10 class) · shot 33-hotel-groups.png**

**MA-21 · Profile · "Hotels" chip, "Date" row · expected: labels that say what they mean · actual: "Hotels" chip with no count or explanation; "Date  Aug 22, 2026" with no label for what the date is (onboarding date, per the card heading) · low · copy · shot 25-profile.png**

**MA-22 · More · section grouping · expected: each tile sits under the section it belongs to · actual: "Payslip Requests" under USERS, "Review Queue" under ASSIGNMENTS, and the "Docs" label while the screen is titled "Documents" (38) · low · inconsistency · shot 24-more.png, 38-documents.png**

**MA-23 · Assistant · quick chips · expected: chips a manager would use · actual: worker-only chips "My payslips", "My contract", "My documents", "My hours", "My messages" for a manager account; input placeholder is worker-oriented ("Ask about your shifts, contract or messages") · medium · flow · shot 41-assistant.png**

**MA-24 · Room board · bottom summary and button row · expected: summary and "Set all on 1. OG" fully visible · actual: Orla covers the right half of "Same rooms as the day before" and the "1. OG" summary line; "Set all on 1. OG" is clipped at the bottom edge · medium · layout (W-R20 class) · shot 34-housekeeping.png**

**MA-25 · Room board · status chips · expected: all chips visible or a clear scroll cue · actual: "2 To ch…" clipped at the right edge with no scroll cue · low · layout · shot 34-housekeeping.png**

**MA-26 · Calendar plan · header · expected: the list says which day it shows · actual: no date in the header; "DEMO ALSTERHOF" is the only label; a large empty band sits above Placements / Mark absence · low · flow · shot 21-calendar.png**

**MA-27 · Documents · missing-documents banner · expected: an ACTIVE manager is not told to upload a tax number and ID · actual: six items listed, as for the worker (Profile shows ACTIVE, 25-profile.png) · high (seen again: W-DOC / W-R1; same account class) · shot 38-documents.png**

**Seen again (one line each, no new finding):** CR-1/W-R3 date formats (MA-18); F-003 two export components (MA-18); W-R20 Orla covering content (MA-8, MA-24); W-DOC/W-R1 document list (MA-27); APPLE-13 app name "Hotel CRM" on the login title (login header); APPLE-5 Orla chip, and the mic on assistant (speech disclosure, APPLE-12); WM-9 naming of requests vs broadcast ("New job request" route is `new-broadcast.tsx`, shot 29); T4 averages (MA-10); WM-10 hotel-group billing (MA-20 class).

## Capture gaps

- **11-now.png is not mgr12.** It shows the App Review demo account (Alex Demo, Sam Demo, +1555 numbers). The orchestrator's MA-4 (no hotel name above "Scheduled: 2", unformatted phones) is confirmed on that account, and on mgr12 the same hotel-name gap shows in MA-6. Phone numbers are unformatted on both. Re-capture on mgr12 to confirm.
- **13-after-login.png** and **14-after-login.png** are two states of the same sign-in attempt, not a successful login. No authenticated capture was taken before 15 (Home behind the Save Password sheet).
- **40-onboarding.png shows Home**, not onboarding. `onboarding.tsx` contains no `Redirect` (grep); the redirect may live in the layout or the worker-only gate, which was not traced. Either the deep link did not land, or the screen is reachable and shows Home for managers. Re-check on the device.
- **44-admin-archive.png shows Home.** This is the intended redirect for non-admins (`admin/archive.tsx:55-58, 84`), not a dead route. The archive content was not seen; an admin account is needed (not used per the brief).
- **42-settings.png shows Profile.** Intended (`settings.tsx`, Redirect to `/(app)/profile`).
- **29-requests-new-broadcast.png** shows "New job request". The route is `requests/new-broadcast.tsx`, which is named differently from its title (WM-9 naming).
- Not captured at all: `admin/hotels/new`, `admin/hotel-groups/new` (admin gated at `admin/hotel-groups/new.tsx:89`), `team/[id]`, `team/contract`, `hotel/[id]` (admin-only delete/archive controls at `hotel/[id].tsx:47`), `request/[id]`, `assignment/[id]`, `attendance/[id]`, `org-chart/[id]`, `notification/[id]`, `wrong-app`. Routes that exist but were not captured are not claimed as passing.
- The Orla chat was opened (41) but no question was sent. The Save Password sheet on 15 was not dismissed by a recorded tap; 20-home.png is the first clean mgr12 Home.

## Writes

None. Read-only review. No sign-in was completed by this agent; no request, shift, invite, approval or export was submitted.

## Not exercised

- Approve / Reject on Review Queue (31): would change a request.
- Export my data / Export on Reports (26): produces a file; not triggered.
- New user submit (43): sends an invitation email, which is prohibited by the brief.
- Save / publish on new request forms (28, 29): writes.
- Orla chat questions and mic (41): not sent.
- Account other than mgr12 for scope comparison (App Review account 11).

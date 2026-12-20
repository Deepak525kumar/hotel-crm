# Checker agent: checker-app (com.fhmhotelservices.checkerapp), 2026-12-20

Budget overrun: the first ~25 min went on sign-in (email field doubled, then Maestro taps missed). Steps 3 (inspection writes), 5 (Settings DE) and 7 (sign-out) are incomplete. Screenshots: `shots/checker/`.

## 1. Coverage
| Screen | Status | Shot |
|---|---|---|
| Consent gate (daily data-protection notice) | visited, passed (Grant) | 00, 01, 02, 04 |
| Home (`(app)/index`) | visited | 04, 12 |
| Profile | visited | 05 |
| Profile → Sign Out | tapped, returned to sign-in | 06 |
| Sign-in (`(auth)/login`) | visited, failed twice then passed | 07–11 |
| Inspection board (`inspection/board`) | visited, empty ("Nothing is waiting") | route-inspection-board |
| Room picker → Select a worker (`inspection/select-worker`) | visited | 13 |
| Select room (`inspection/select-room`) | partial: worker card tap did not navigate | 14 |
| Orla (`assistant`) | visited, question answered | 15–18 |
| Routes deep-linked + screenshot only: shifts, attendance, calendar, history, jobs, leaderboard, notifications, profile, documents, hr, settings, consent, onboarding, inspection/select-room | screenshot captured, NOT reviewed in detail (time budget) | `route-*.png` |
| inspection/room/[roomDayId], rating/[id], verification/[id] | not reached (no room ready) | — |
| shift/[id], job/[id], offer/[id], attendance/[id], notification/[id] | not reached | — |

## 2. Element map (what I saw)
- **Consent gate:** title "Daily data-protection notice" (EN); body German legal text; "Notice version: v1"; buttons "Grant" and "Decline" at end of scroll.
- **Home (chk121, Demo Alsterhof):** greeting, ROOM CHECKS card (Start checking), OVERVIEW (Upcoming 5 / Completed 0), UPCOMING list with "View all", OPEN JOBS (checker jobs at Förde Kiel / Alsterhof / Hafenblick, Sat 26 Dec), "Browse open jobs", Orla FAB, tab bar Home/Schedule/Attendance/History/Profile.
- **Profile:** name, email, role badge, Direct Manager, Created by, quick links (Leaderboard, View Documents, View HR & Payroll, View Consent), Sign Out.
- **Inspection board:** "Rooms to check", hotel name, empty state text, link "Room not on this list? Use the room picker".
- **Select a worker:** 6 workers IN PROGRESS, all Demo Alsterhof. Card tap by text did not navigate.
- **Orla:** chips (My payslips, My inspections, My contract, My documents, My hours, My messages, My shifts, Upcoming shifts), input, mic, send, History/Copy/New chat.

## 3. Findings
- **CK-1** · inspection/board · "Room not on this list? Use the room picker" · medium · flow
  - Repro: Home → Start checking → board → tap the link.
  - Expected: a room picker.
  - Actual: "Select a worker" screen (6 workers). The copy says room, the screen asks for a worker.
  - Screenshot: `shots/checker/13-room-picker.png`
- **CK-2** · inspection/select-worker · worker card "Demo Noah Fiktiv 32" · high · bug (unverified)
  - Repro: open Select a worker, tap a card by its text.
  - Expected: next step (room list).
  - Actual: stays on the same screen (2 attempts). Could be a Maestro tap-target issue, so confirm by hand.
  - Screenshot: `shots/checker/14-select-room-after-worker.png`
- **CK-3** · Orla (assistant) · "which rooms are waiting for inspection?" · high · inconsistency
  - Repro: Orla → type question → send.
  - Expected: a list of rooms, or the board's empty state.
  - Actual: "Demo Alsterhof has no room list yet, so there is no room board." But the picker lists 6 in-progress workers at Demo Alsterhof, and the board exists.
  - Screenshot: `shots/checker/18-orla-answer-3.png`
- **CK-4** · all screens · back label · medium · copy/bug
  - On every checker screen the iOS back label reads "Hotel CRM Worker" (the worker app's name). Expected "Hotel CRM Checker" or the screen title.
  - Screenshot: `shots/checker/00-launch.png`
- **CK-5** · consent gate · notice body · medium · i18n
  - The English gate title and buttons sit over a fully German legal text. The app has no English notice text to show. Either the language is a choice or the notice text is unlocalized; state which.
  - Screenshot: `shots/checker/02-consent-bottom.png`
- **CK-6** · sign-in · error text · low · copy
  - Raw API text "Request body validation failed" shown to the user (with a doubled email typed by my flow). Expected a translated message, like the "Email and password are required." message.
  - Screenshot: `shots/checker/08-after-signin.png`
- **CK-7** · inspection board · empty state · low · flow (demo gap)
  - Board says "Nothing is waiting for a check right now." Demo Alsterhof has no room ready for inspection on 20 Dec, so steps 3 (Complete/Rework) could not run. This is a demo-data gap, not an app bug.
  - Screenshot: `shots/checker/route-inspection-board.png`

## Writes
- Consent grant, daily notice, account `checker@demo.com` ("Sam Demo"). This is NOT a seeded demo-20261220 account; it appears to be a pre-existing account on the same production backend. It was the account already signed in when I started. Record as a write to a non-seed account: the consent record was created. Screen: consent gate, after launch.
- Consent grant, daily notice, account `chk121@demo-20261220.invalid`. Screen: consent gate, after second sign-in (shot 12).
- Orla chat message "which rooms are waiting for inspection?" for chk121. Creates a chat record, no data change. Screen: Orla.
- Sign-in attempts for chk121: 2 failed (client-side validation, no account write), 1 successful.
- Sign-out from the "Sam Demo" account (session only).
- No inspections recorded, no rework, no room actions.

## Not exercised
- Step 3 (inspection Complete and Rework): no room ready today; select-room step did not open.
- Step 4 (History past inspection detail): route screenshot taken only, not opened.
- Step 5 (Settings → Deutsch and back): not done (time budget).
- Step 7 (sign-out from chk121 and tap count): not done; the app is still signed in as chk121.
- Consent Decline: not exercised (would lock the account for the day).
- Forgot password: not exercised (sends email).
- Route detail review of shifts, attendance, calendar, history, jobs, leaderboard, notifications, documents, hr, settings, onboarding: screenshots only.

# Agent: worker (com.fhmhotelservices.workerapp, iOS simulator, 1.0.5 (6), production API)

Status: PARTIAL. Stopped at roughly 25 minutes over budget per coordinator direction. Login, consent, home, rooms list and schedule list were exercised. Most interactive worker flows were not reached.

## 1. Coverage
| Screen | Status | Notes |
|---|---|---|
| Daily data-protection notice (first screen) | visited, full | Scrolled to bottom; Grant tapped; Decline not tapped (see Not exercised) |
| Login | visited | w1201 signed in; a mistyped email gave "Invalid credentials" |
| Data-protection consent (/consent) | visited | Shows Granted / Withdraw (Withdraw not tapped) |
| Home | visited, partial | Stats and upcoming shifts read; shift card not opened |
| Rooms | visited, list only | 101 and 103 are mine; room detail, Start/Finish/DND not reached |
| Schedule | visited, list only | Calendar icon and search not exercised; absence not marked or deleted |
| Attendance | tab tapped, screenshot taken (shots/worker/40-Attendance.png), not reviewed | not exercised |
| Profile | tab tapped on w1201 (shots/worker/50-Profile.png), not reviewed in detail; earlier profile view was on the non-demo session (see W-013) | Quick links not opened |
| Settings | initial view only | Appearance and Language present; Language EN→DE→AR→EN not switched; Reset password not tapped (sends email) |
| Sign Out | exercised on a non-demo session | see Writes and Findings |
| Shift detail / check-in / check-out | not reached | |
| Marketplace / job / offer | not reached | |
| Notifications | not reached (9+ unread badge seen) | |
| Leaderboard | not reached | |
| Documents | not reached | |
| HR / payslip | not reached | payslip request not exercised: emails |
| Orla assistant | not reached | |
| Logout (w1201) | not reached | w1201 is still signed in on the simulator |
| Edge accounts (edge-left, edge-pending, edge-paused, edge-de, edge-ar) | not reached | |
| w1101 (geofenced check-in) | not reached | |

## 2. Element map (what was observed)
- **Consent notice:** title "Daily data-protection notice", subtitle "Please review and accept today's data-protection notice to continue. This is required once each day.", "Notice version: v1", a scrollable German legal text (13 sections), buttons **Grant** (filled) and **Decline** (outlined). Grant: records consent and opens the Data-protection consent screen (not the login or home screen). Decline: not tapped.
- **Login:** "Hotel CRM / Worker Portal", fields Email and Password, **Sign In**, **Forgot password?** (sends email, not exercised). Wrong credentials: red "Invalid credentials".
- **Consent (/consent):** back link "← Back", card "Granted" with "Decided 20/12/2026, 4:45:58 AM · notice v1" and **Withdraw** link. Back returns to the previous screen.
- **Home:** greeting "Good morning", stat tiles Upcoming 4, Completed 16, Rooms Completed 83, Rating 85.5; "UPCOMING SHIFTS" cards (CONFIRMED, Demo Alsterhof, dates) with "View all"; bell with 9+ badge; **Orla** floating button; bottom tabs Home, Rooms, Schedule, Attendance, Profile.
- **Rooms:** "Demo Alsterhof", "MY ROOMS" (101, 103, marked Mine, Needs cleaning, Stayover, 35 min), "GIVEN TO COLLEAGUES" tiles greyed with lock icons, "For Demo <name>" text truncated with ellipsis.
- **Schedule:** "Schedule" title, calendar icon, bell 9+, search field "Search by hotel, city, date or status", "UPCOMING SHIFTS" cards: one CANCELLED (Tue 29 Dec), then CONFIRMED (Sat 26, Fri 25, Thu 24, Wed 23 Dec). Every card titled "Shift" with hotel and date only.
- **Profile (non-demo session, seen before sign-out):** name card with role and status chips, "REPORTING LINE", "QUICK LINKS" (View Documents, View HR & Payroll, View Leaderboard, Jobs, View Consent), **Sign Out** at the very bottom of the list (below the fold).
- **Settings:** "Appearance" with radio buttons ("Match device" described), "Language", "Reset password" (not tapped).

## 3. Findings
Recorded as: id · screen · element · severity · category

**F-001** · Consent notice (first screen) · legal text §2 · high · copy / apple-review
- Repro: fresh launch of 1.0.5 (6), open the app, read the notice.
- Expected: complete legal text with the Datenschutzbeauftragter contact filled in or a clear statement that none is appointed.
- Actual: "[Name / Funktion], [Anschrift], E-Mail: [datenschutz@…]" placeholders remain in the German notice.
- Screenshot: shots/worker/02-consent-bottom-live.png (§2 visible)
- Status: confirmed here; it was already in findings-raw.md as F-001.

**W-002** · Consent notice · body and chrome · high · i18n
- Repro: English device locale (the simulator), first launch.
- Expected: the notice is available in the device/app language, or the English UI goes with an English notice (or an explicit "German only" label).
- Actual: the chrome is English ("Daily data-protection notice", "Grant", "Decline") but the full legal text is German only, with no translation or language note.
- Screenshot: shots/worker/01-launch-first-screen.png, 02-consent-bottom-live.png
- Note: checked against the locale catalogue; not yet compared with the frontend/mobile locale files.

**W-003** · Consent notice · Grant / Decline · medium · flow
- Repro: scroll to the bottom and tap Grant.
- Expected: Grant leads into the app (login or home) on the first run, as the flow reads.
- Actual: Grant records consent and lands on the "Data-protection consent" management screen (Granted, Withdraw). The user must press Back to reach the app. Login was reached only after that Back and a new launch.
- Screenshot: shots/worker/04-after-grant-login.png
- Note: this may be a deliberate post-consent screen; it reads as a dead end to a first-time user.

**W-004** · Consent notice · Decline · medium · apple-review (not exercised)
- Decline was not tapped, so its outcome (sign-out, lock, or retry) is unknown. It needs a test on a dedicated account that the owner allows to be refused consent. Not reported as a defect.

**W-005** · Consent notice · Grant / Decline labels · low · copy / a11y
- "Grant" is ambiguous next to a legal notice; "Accept" or "I have read and accept" would read more clearly to a reviewer. Decline's effect is not explained on screen.

**W-006** · Profile · Sign Out · medium · flow
- Repro: Profile tab, then tap Sign Out.
- Expected: one tap signs out and returns to the login screen.
- Actual: Sign Out sits below the Quick Links card, under the Orla button and off the first screen. A scroll is needed to reach it. Two taps made no visible change (screens 07 and 08, since removed because they showed a non-demo account); a third tap after scrolling worked. So sign-out needed more than one tap, and the first two taps did nothing visible.
- Screenshot: shots/worker/12-after-signout.png (login after success)
- Sign-out ran on the non-demo session, not on a demo account.

**W-007** · Login · Email field · low · bug (test-tool artifact, not a product defect)
- The first Maestro input dropped its leading "1" ("w201@…"). Not reported as a product bug. A later clean relaunch typed correctly.

**W-008** · Login · error text · low · copy
- "Invalid credentials" is shown for a wrong email. That is clear enough, but the message does not say whether the account exists. Recorded as acceptable.

**W-009** · Schedule · shift cards · medium · copy / inconsistency
- Every shift card is titled "Shift" with the hotel and a date. No start time, shift name or role is shown on the card, so cards cannot be told apart in the list.
- Screenshot: shots/worker/30-Schedule.png

**W-010** · Schedule · upcoming list · low · bug
- A CANCELLED shift (Tue 29 Dec) appears in "UPCOMING SHIFTS" with a red badge. Check whether cancelled shifts belong in the Upcoming list.

**W-011** · Rooms · given-to-colleagues tiles · low · flow
- Locked tiles show "For Demo <name>" truncated with an ellipsis and a padlock, but nothing explains why they are locked or who to contact.
- Screenshot: shots/worker/20-Rooms.png

**W-012** · Home · "9+" badge · low · inconsistency
- The bell shows "9+" on Home, Rooms and Schedule. Not checked against the notifications list, so not confirmed.

**W-013** · Session on the simulator at start · high · security (needs owner attention)
- The simulator started signed in to a production non-demo account (worker@demo.com, "Alex Demo") with a non-demo hotel ("test hotel"). The app is built against the production API (confirmed in the bundle). The session was signed out, and no writes were made to that account except the Sign Out call. The owner should check which account this is and whether a session was left on the device.

## 4. Writes (production)
| When (local, 20/12) | Screen | Record | Undo |
|---|---|---|---|
| 04:45:58 | Consent (Grant) for w1201 | Daily data-protection consent GRANTED, notice v1 | Withdraw on the consent screen, or the teardown script removes seeded consent rows |
| ~04:53 to 04:59 | Profile > Sign Out, non-demo account worker@demo.com | Session revoked (up to 3 taps, first two no-op) | Sign in again on the device |
| ~05:01 and ~05:03 and ~05:04 | Login, w1201 with a mistyped email | Failed login attempts ("Invalid credentials") | None needed; check for lockout counters if any |
| ~05:05 | Login, w1201 with correct email | Session created for w1201 | Sign Out (not yet done) |
| ~05:09 to 05:10 | Rooms, Schedule tabs | Read-only | None |

## 5. Not exercised, and why
- Decline (consent): would record a refusal on a demo account; needs owner approval.
- Withdraw (consent): would revoke the day's consent; not needed for coverage.
- Reset password, Forgot password: sends email (hard rule).
- Payslip request, HR document requests, user creation: send email or create records.
- Check-in/out, room Start/Finish/DND, absence add/delete, marketplace accept, notification mark-read, document delete: writes, not reached within the time budget. Still open for the next pass.
- Language switch EN→DE→AR→EN and dark mode: not reached (Settings only opened).
- Orla question: not reached.
- Edge accounts and w1101 geofence: not reached.
- Frontend locale comparison for W-002: not done.

## Screenshot review (worker-review agent)

Scope: the 14 captures shots/worker/60-* to 73-* (worker app 1.0.5 (6), iPhone, signed in as w1201 "Demo Noah", Demo Alsterhof). Read-only: no taps, no writes, no code changed. Findings from the earlier traversal above are not repeated; cross-references are given as W-0nn.

Capture check first. Three files do not show the screen their name gives:
- 65-onboarding.png shows Home ("Good morning", Demo Noah). No onboarding screen was captured.
- 68-calendar.png is byte-identical to 67-attendance.png (same md5). No calendar screen was captured.
- 72-shifts.png shows the Schedule screen (same as 30-Schedule.png). Treat it as the Schedule screen.

### Coverage
| Capture | Screen actually shown | Status |
|---|---|---|
| 60-documents | Documents | reviewed |
| 61-hr | HR & Payroll | reviewed |
| 62-settings | Settings | reviewed |
| 63-profile-details | My details | reviewed |
| 64-consent | Data-protection consent | reviewed |
| 65-onboarding | Home (not onboarding) | mislabelled, onboarding not reached |
| 66-assistant | Orla assistant | reviewed |
| 67-attendance | Attendance | reviewed |
| 68-calendar | Attendance (duplicate of 67) | mislabelled, calendar not reached |
| 69-leaderboard | Leaderboard | reviewed |
| 70-marketplace | Job Marketplace | reviewed |
| 71-notifications | Notifications | reviewed |
| 72-shifts | Schedule | reviewed (same screen as 30-Schedule) |
| 73-rooms | Rooms | reviewed |

Also seen in passing: Home (65), reviewed as the Home screen with its element map below.

### Findings

**W-R1** · Documents · "Missing required documents" banner · high · apple-review
- What I see: amber banner "Please upload the following missing documents:" listing Tax Number, Social Security, Health Insurance, ID Card, Passport, Proof of Address. Same worker's My details shows Status ACTIVE, start date 22 Aug 2026.
- Expected: an active employee is not told that identity documents are missing unless the hotel has actually requested them, and then the reason is stated (for example "requested by your hotel manager", with a due date). Six items including both ID card and passport, with no explanation, reads as an unfinished or alarming state to a reviewer.
- Screenshot: shots/worker/60-documents.png

**W-R2** · HR & Payroll · Contract Status card · high · bug
- What I see: "No Active Contract. You do not have a contract in the system yet." Same worker is ACTIVE, started 22 Aug 2026, and has a fulfilled payslip for Nov 2026.
- Expected: either a contract summary (or "contract on file" with its period) or wording that does not contradict an active employment. As it stands the screen implies the employment is not real. The Orla chip "My contract" (W-R35) leads to the same empty answer.
- Screenshot: shots/worker/61-hr.png

**W-R3** · All screens · date and time formats · high · i18n (inconsistency)
- What I see, five formats in one app: "22 Aug 2026" (My details); "2026-11-01 to 2026-11-30" and "20 Dec 2026" (HR); "20/12/2026, 5:03:43 AM" (consent); "12/20/26, 5:02 AM" (notifications); "Sat, 19 Dec" and "Planned 7:00 AM–3:00 PM" (Attendance, Schedule).
- Expected: one date format and one time format, as the recent "one date format" commit intends (a839be95). Notifications are the clearest break: US month-first with a two-digit year in a German hotel app.
- Screenshots: 61-hr.png, 63-profile-details.png, 64-consent.png, 71-notifications.png, 67-attendance.png

**W-R4** · Documents · Upload document buttons · medium · inconsistency
- What I see: "Take photo" is a filled teal button; "Choose photo" and "Choose file" are plain text in the same row.
- Expected: one primary action styled as primary, and the others as secondary (same treatment, or a clear hierarchy). Matches the brief's "single filled button among plain-text ones" check.
- Screenshot: shots/worker/60-documents.png

**W-R5** · Documents · "Take photo" label · medium · a11y
- What I see: dark label on a dark teal fill. Contrast was judged by eye, not measured; the label looks well below 4.5:1.
- Expected: white or near-white label on the teal fill, or a lighter fill. Verify with a colour-contrast tool against the design token.
- Screenshot: shots/worker/60-documents.png

**W-R6** · Documents · upload control · medium · flow
- What I see: the six missing items are listed but not selectable, and the upload card does not say which document type a photo will be filed under. A worker who takes a photo cannot tell whether it satisfies "Passport" or "Tax Number".
- Expected: each missing item offers its own upload action, or the upload asks for the document type first.
- Screenshot: shots/worker/60-documents.png

**W-R7** · Documents · amber banner text · low · a11y
- What I see: amber/brown text on a pale yellow panel with a yellow border. Contrast estimated by eye as borderline.
- Expected: check against 4.5:1 for body text.
- Screenshot: shots/worker/60-documents.png

**W-R8** · Settings and My details · Back link position · medium · inconsistency
- What I see: "← Back" sits at about x=65 on Documents, HR, Consent and Orla, but is pushed flush to the left screen edge (about x=0) on Settings and My details. The page titles also start at different left margins (Settings and My details are indented less).
- Expected: the same left inset and the same Back position on every detail screen.
- Screenshots: shots/worker/62-settings.png, shots/worker/63-profile-details.png (compare with 60-documents.png)

**W-R9** · Notifications, Leaderboard, Job Marketplace · no Back link and no active tab · medium · flow
- What I see: none of these three screens has a Back link. Marketplace shows the tab bar with no tab highlighted, so nothing shows where the user is. Notifications and Leaderboard are reached from the bell or quick links and also have no way back on screen.
- Expected: a Back link (or a highlighted parent tab) on every non-root screen. Relying on the iOS swipe gesture is not visible to a reviewer and is not discoverable.
- Screenshots: shots/worker/71-notifications.png, shots/worker/69-leaderboard.png, shots/worker/70-marketplace.png

**W-R10** · Settings · footer text under Orla · medium · a11y
- What I see: "These preferences are saved on this device. Y[ou]… also syncs to your account." runs under the floating Orla button, so the sentence is cut off.
- Expected: Orla does not cover body copy, or the page has bottom padding for it.
- Screenshot: shots/worker/62-settings.png

**W-R11** · Settings · Reset password · low · inconsistency
- What I see: full-width grey button, while every other primary action in the app is teal. It sends an email, so it was not tapped (see Not exercised).
- Expected: same button style as other secondary actions in the app, and a note that it emails the user.
- Screenshot: shots/worker/62-settings.png

**W-R12** · Settings · language list · low · i18n
- What I see: Deutsch, English (ticked), اردو, العربية, Français, Українська. Catalogues for these exist in the mobile locale file (worker-app and shared locales.ts). Whether each catalogue is complete, and how the RTL languages lay out, was not checked (no language switch was performed).
- Expected: list only the languages that are fully translated, or mark partial ones.
- Screenshot: shots/worker/62-settings.png

**W-R13** · My details · Status and Job title values · low · copy
- What I see: Status "ACTIVE" in raw upper case. Job title "Demo", which reads as a placeholder. Role is shown translated as "Worker".
- Expected: a readable status label ("Active") and a real job title. "Demo" is seed data, but a reviewer sees it as unfinished.
- Screenshot: shots/worker/63-profile-details.png

**W-R14** · Data-protection consent · Withdraw · medium · flow
- What I see: "Withdraw" is a plain teal text link beside "Granted" with no explanation of what withdrawing does (the app may stop working until consent is given again). Not tapped, so no confirmation dialog was seen.
- Expected: a destructive action with a clear consequence line and a confirmation step.
- Screenshot: shots/worker/64-consent.png

**W-R15** · Data-protection consent · decided timestamp · low · bug (verify)
- What I see: "Decided 20/12/2026, 5:03:43 AM · notice v1". The earlier traversal recorded the Grant at 04:45:58 for this account (agent-worker.md, Writes).
- Expected: either a second grant was recorded at 05:03 (check the consent rows in the database), or the displayed time is wrong. Not confirmed either way.
- Screenshot: shots/worker/64-consent.png

**W-R16** · Onboarding · capture · medium · bug (evidence or deep link)
- What I see: the file named 65-onboarding.png shows Home.
- Expected: the onboarding deep link opens onboarding. Either the link is wrong or the capture was taken after a redirect. Re-run this capture before counting onboarding as reviewed.
- Screenshot: shots/worker/65-onboarding.png

**W-R17** · Calendar · capture · medium · bug (evidence or deep link)
- What I see: 68-calendar.png is byte-identical to 67-attendance.png. The calendar screen (Schedule's calendar icon) was not reviewed.
- Expected: a distinct calendar capture. Re-run.
- Screenshot: shots/worker/68-calendar.png

**W-R18** · Schedule · "Upcoming shifts" order · medium · bug
- What I see: the list runs Tue 29 Dec (cancelled), Sat 26, Fri 25, Thu 24, Wed 23. The soonest shift is at the bottom. Home's "Upcoming shifts" uses the same descending order (Sat 26 first).
- Expected: ascending order from the next shift (Wed 23) at the top, or an explicit label such as "Latest first".
- Screenshots: shots/worker/72-shifts.png, shots/worker/65-onboarding.png (Home)

**W-R19** · Home · Rating tile · medium · copy
- What I see: "85.5" in green with no unit. The Leaderboard shows the same worker as 85.5 with a "High" pill and four stars out of five. Notifications describe checks as "Average score 83 out of 100".
- Expected: one scale, with the unit shown on the tile (for example "/100"), and the leaderboard's stars explained or removed.
- Screenshots: shots/worker/65-onboarding.png (Home), shots/worker/69-leaderboard.png

**W-R20** · Home, Schedule, Attendance, Leaderboard, Notifications, Rooms · Orla button over content · medium · a11y
- What I see: the floating Orla button covers the third upcoming shift card on Home (Thu 24 Dec), the last visible card on Schedule and Attendance, the Rooms tile 302, and the bottom of the Leaderboard and Notifications lists. Content under it cannot be read or tapped while the button sits there.
- Expected: list padding at the bottom so the last item clears the button, or a collapsing Orla button on scroll.
- Screenshots: shots/worker/65-onboarding.png, 72-shifts.png, 67-attendance.png, 69-leaderboard.png, 71-notifications.png, 73-rooms.png

**W-R21** · Attendance · "Last 30 days" summary · medium · bug (layout)
- What I see: "126h 32m" wraps onto two lines, so "Hours" sits lower than "Shifts" and "Late". The three figures no longer share a baseline.
- Expected: the value fits on one line (smaller font or wider column), with the labels aligned.
- Screenshot: shots/worker/67-attendance.png

**W-R22** · Attendance · "Late 1" · low · copy
- What I see: orange "1" under "Late" with no legend and no link to the shift it refers to.
- Expected: tapping it opens the late shift, or the label says "1 late arrival".
- Screenshot: shots/worker/67-attendance.png

**W-R23** · Leaderboard · ranks 2 to 9 · medium · copy
- What I see: subtitle "Top performers ranked by average rating", but ranks 2 to 9 show "—" with "0 ratings · 0% completion". The order among unrated workers is not explained, so it looks arbitrary.
- Expected: unrated workers are shown separately ("No ratings yet") or the sort key matches the subtitle.
- Screenshot: shots/worker/69-leaderboard.png

**W-R24** · Leaderboard · colleagues' names and ratings · medium · security (owner decision)
- What I see: a worker can see the full names, average ratings and completion rates of every colleague in the list.
- Expected: owner to decide whether workers may see colleagues' ratings at all. If yes, keep. If no, show only the worker's own rank. Not reported as a defect; it needs a decision.
- Screenshot: shots/worker/69-leaderboard.png

**W-R25** · Leaderboard · "23 ratings" · low · copy
- What I see: "23 ratings · 100% completion" for the worker, against "Completed 16" on Home and "Rooms Completed 83". The counts are not explained anywhere.
- Expected: say what is counted, or use the same count as Home.
- Screenshots: shots/worker/69-leaderboard.png, shots/worker/65-onboarding.png

**W-R26** · Leaderboard · worker names · low · copy
- What I see: names such as "Demo Sofia Platzhalter 10", "Demo Lena Entwurf 16", "Demo Emma Vorlage 20", "Demo Sofia Muster 12", "Demo Noah Fiktiv 32". These are seed placeholders (Platzhalter, Entwurf, Vorlage, Muster, Fiktiv mean placeholder, draft, template, sample, fictional).
- Expected: not a product defect. Seed data for the App Store demo should use names that read as normal, or the reviewer will see the list as unfinished.
- Screenshot: shots/worker/69-leaderboard.png

**W-R27** · Job Marketplace · role label · medium · i18n
- What I see: each card title is "cleaner" in lower case, which is the raw role value. Home and My details show "Worker" translated.
- Expected: the translated role label, capitalised, as in the other screens. Commit d1b61dc9 says role labels were translated, so this looks like a missed screen.
- Screenshot: shots/worker/70-marketplace.png

**W-R28** · Job Marketplace · card affordance · medium · flow
- What I see: cards have no chevron, no "Apply" button and no status other than "0/2 filled". Nothing shows whether they can be tapped or what happens next.
- Expected: a visible action (Apply or View), or a note that applying is by the manager. Tapping was not tried (see Not exercised).
- Screenshot: shots/worker/70-marketplace.png

**W-R29** · Job Marketplace · overlap with own shift · medium · flow
- What I see: "cleaner · Demo Alsterhof · Wed, 23 Dec · 07:00 – 15:00 · 0/2 filled". The same worker has a CONFIRMED Alsterhof shift on Wed 23 Dec (Schedule list), with the same hours.
- Expected: the marketplace hides or flags jobs that overlap a confirmed shift, and applying is refused with a reason. Whether the app blocks an application was not tested (it would be a write). Check against the server rule.
- Screenshots: shots/worker/70-marketplace.png, shots/worker/72-shifts.png

**W-R30** · Notifications · timestamps · medium · i18n
- What I see: six notifications, all stamped "12/20/26, 5:02 AM" (month first, two-digit year). They were all created in the same minute, which is probably the seed run.
- Expected: the app's date format (see W-R3). The identical stamps are a seed artefact, not a product issue.
- Screenshot: shots/worker/71-notifications.png

**W-R31** · Rooms · colour for routine status · low · copy
- What I see: the two "Mine" rooms (101, 103) have a red border and a pink fill for "Needs cleaning". That is the normal state of a room that has to be cleaned, but it looks like an error.
- Expected: a neutral or amber treatment for "Needs cleaning", with red kept for overdue or blocked.
- Screenshot: shots/worker/73-rooms.png

**W-R32** · Rooms · locked tiles · medium · a11y
- What I see: "Needs cleaning", "Stayover" and the "For Demo …" line are grey or pink on a pale pink fill. Contrast estimated by eye as well below 4.5:1 for small text.
- Expected: a readable text colour on the locked tiles (the lock already carries the state).
- Screenshot: shots/worker/73-rooms.png

**W-R33** · Schedule · "UPCOMING SHIFTS" heading · low · inconsistency
- What I see: the section heading sits above the search field, not above the list it names.
- Expected: heading directly above the list, search above the heading, or the search moved into the header row.
- Screenshot: shots/worker/72-shifts.png

**W-R34** · Orla · header · medium · inconsistency
- What I see: the "← Back" link runs into the large "Orla" title. The subtitle "AI assistant · can make mistakes" wraps and leaves "mistakes" alone on its own line. The header actions "History", "Copy" and "New chat" are crowded to the right. "Copy" is faded, which reads as disabled, and there is nothing to copy on an empty chat.
- Expected: the header layout of the other detail screens (Back on its own line, title below). Disable Copy visibly and hide it when there is no message.
- Screenshot: shots/worker/66-assistant.png

**W-R35** · Orla · quick-reply chips · low · flow
- What I see: "My shifts" and "Upcoming shifts" are two chips for the same thing. "My contract" leads to an answer that will say there is no contract (see W-R2).
- Expected: one chip per action, and the contract answer agrees with HR & Payroll. Per the owner's rule, check whether an existing Orla tool covers this before proposing a new one.
- Screenshot: shots/worker/66-assistant.png

**W-R36** · Orla · microphone icon · low · inconsistency
- What I see: the microphone in the input is a colour emoji, while the rest of the screen uses line icons.
- Expected: the same icon set as the rest of the app.
- Screenshot: shots/worker/66-assistant.png

Positive, recorded for balance: Orla's "AI assistant · can make mistakes" label is shown on screen, which covers the App Store 2.3.1 disclosure point (the description still needs checking). Attendance durations check out against the times shown (7:00 to 14:40 = 7h 40m; 7:00 to 14:00 = 7h 0m; 7:00 to 14:12 = 7h 12m).

### Element map

**Documents (60)**
| Element | Observed | Notes |
|---|---|---|
| Back | top-left, about x=65 | W-R8 |
| Title "Documents" | large bold | |
| Missing required documents banner | six items, amber | W-R1, W-R7 |
| Take photo | filled teal, dark label | W-R4, W-R5 |
| Choose photo / Choose file | plain text | W-R4 |
| Empty state | "No documents uploaded yet" centred | fine |
| Orla | floating, bottom right | not covering content |

**HR & Payroll (61)**
| Element | Observed | Notes |
|---|---|---|
| Back | about x=65 | W-R8 |
| Contract Status card | "No Active Contract" | W-R2 |
| Payslip Requests | "Request Payslip" teal text link | not tapped, sends email |
| Payslip row | "2026-11-01 to 2026-11-30", Fulfilled (green), "Requested on: 20 Dec 2026" | W-R3 |
| Orla | floating | |

**Settings (62)**
| Element | Observed | Notes |
|---|---|---|
| Back | flush left, about x=0 | W-R8 |
| Appearance | Match device (selected), Light, Dark | fine |
| Language | Deutsch, English (ticked), اردو, العربية, Français, Українська | W-R12 |
| Reset password | grey full-width button | not tapped (sends email); W-R11 |
| Footer note | cut off under Orla | W-R10 |

**My details (63)**
| Element | Observed | Notes |
|---|---|---|
| Back | flush left | W-R8 |
| IDENTITY card | Name, Email, Role "Worker" | role translated |
| EMPLOYMENT card | Employee ID DEMO-20261220-0033, Job title "Demo", Start date 22 Aug 2026, Status ACTIVE | W-R13, W-R3 |
| Section labels | letter-spaced upper case | differs from the sentence-case section labels on HR and Documents (style note, no separate finding) |

**Data-protection consent (64)**
| Element | Observed | Notes |
|---|---|---|
| Back | about x=65 | |
| Granted card | green "Granted", "Decided 20/12/2026, 5:03:43 AM · notice v1" | W-R15, W-R3 |
| Withdraw | plain teal link | not tapped; W-R14 |

**Home (65, mislabelled as onboarding)**
| Element | Observed | Notes |
|---|---|---|
| Greeting | "Demo Noah", "Good morning" | |
| Bell | 9+ badge | |
| Overview tiles | Upcoming 4, Completed 16, Rooms Completed 83, Rating 85.5 | W-R19 |
| Upcoming shifts | three CONFIRMED cards (Sat 26, Fri 25, Thu 24 Dec), View all | W-R18, W-R20; card titles "Shift" as in W-009 |
| Orla | floating, covers third card | W-R20 |
| Tab bar | Home, Rooms, Schedule, Attendance, Profile | Home selected |

**Orla assistant (66)**
| Element | Observed | Notes |
|---|---|---|
| Back, title, subtitle | crowded; subtitle orphan word | W-R34 |
| History, Copy, New chat | Copy faded | W-R34 |
| Empty-state text | "How can I help?" centred | |
| Chips | My payslips, My contract, My documents, My hours, My messages, My shifts, Upcoming shifts | W-R35 |
| Input | "Ask about your shifts, contract or messages...", microphone, send (disabled look) | W-R36 |
| Disclosure | "can make mistakes" in the header | positive |

**Attendance (67; 68 is identical)**
| Element | Observed | Notes |
|---|---|---|
| Title, bell | 9+ badge | |
| Last 30 days card | 16 Shifts, 126h 32m Hours, 1 Late | W-R21, W-R22 |
| Shift cards | Sat 19, Fri 18, Sat 12, Tue 8 Dec, each Present, Planned time, actual time, duration | durations correct |
| Orla | covers the fourth card | W-R20 |
| Tab bar | Attendance selected | |

**Calendar (68)**
Not reviewed: the capture is the Attendance screen (see W-R17).

**Leaderboard (69)**
| Element | Observed | Notes |
|---|---|---|
| Title and subtitle | "Top performers ranked by average rating" | W-R23 |
| Rank 1 row | 85.5, High pill, four stars, "23 ratings · 100% completion" | W-R19, W-R25 |
| Ranks 2 to 9 | medals for 2 and 3, plain numbers for 4 to 9, "—" scores, "0 ratings · 0% completion" | W-R23, W-R26 |
| Rows | all show full names and ratings | W-R24 |
| No Back link | none | W-R9 |

**Job Marketplace (70)**
| Element | Observed | Notes |
|---|---|---|
| Title | "Job Marketplace" | |
| Search | "Search jobs..." | |
| Three job cards | "cleaner", Förde Kiel / Alsterhof / Hafenblick, Wed 23 Dec 07:00 to 15:00, 0/2 filled | W-R27, W-R29 |
| Card action | none visible | W-R28 |
| No Back link, no active tab | | W-R9 |

**Notifications (71)**
| Element | Observed | Notes |
|---|---|---|
| Title, Mark all as read | teal text link | fine |
| Six cards | "Your shift was checked", room counts and average scores (83, 86, 89, 87, 81, 87), 12/20/26 5:02 AM, unread dot, chevron | W-R30, W-R3 |
| Orla | covers the last card | W-R20 |
| No Back link | | W-R9 |

**Schedule, captioned Shifts (72)**
| Element | Observed | Notes |
|---|---|---|
| Title, calendar icon, bell 9+ | | |
| UPCOMING SHIFTS heading and search | heading above the search field | W-R33 |
| Cards | CANCELLED Tue 29 Dec; CONFIRMED Sat 26, Fri 25, Thu 24, Wed 23 Dec | W-R18; cancelled card in the list is W-010 |
| Orla | covers Wed 23 card | W-R20 |

**Rooms (73)**
| Element | Observed | Notes |
|---|---|---|
| Title, subtitle "Demo Alsterhof" | | |
| MY ROOMS | 101 and 103, Mine pill, Needs cleaning, Stayover, 35 min | W-R31 |
| GIVEN TO COLLEAGUES | 104 to 302 locked tiles, "For Demo …" truncated | truncation is W-011; contrast W-R32 |
| Orla | covers tile 302 | W-R20 |

### Writes
None. This review was read-only: no taps, no requests, no edits to any file except this report.

### Not exercised, and why
- Onboarding and Calendar: not reached. Their captures show other screens (W-R16, W-R17).
- Taps on Documents (upload), Request Payslip, Reset password, Withdraw, Mark all as read, Apply on the marketplace, Orla questions and card taps: they were not run, either because they write or send email, or because this pass was capture review only.
- Language switch and RTL layout (Urdu, Arabic): not run.
- Colour contrast: judged by eye from the PNGs. Measure against design tokens before treating any a11y item as confirmed.
- Locale completeness for Français and Українська: only the presence of the language entry was checked, not every key.

### Counts for this section
- High: 3 (W-R1, W-R2, W-R3)
- Medium: 21
- Low: 12
- Total: 36. Apple-review items: W-R1, W-R2; also W-R13 and W-R26 read as unfinished to a reviewer.

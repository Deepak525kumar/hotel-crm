# App Review path: what a reviewer meets, step by step (2026-12-20)

Build: 1.0.5 (6) of all three apps, iPhone 18 Pro Max simulator (iOS 27.3), against production.
Cold install = uninstall, `simctl keychain reset`, reinstall from the same bundle, `simctl privacy reset all`.
Credentials: the App Review demo accounts from `docs/09-mobile/APP_REVIEW_SUBMISSION.md` §1 (`test hotel`).
Screens: `shots/apple/`. Static review of plists, manifests and strings: `agent-apple-static.md` (APPLE-1..15).

Legend: **BLOCK** = likely rejection on its own · **STOP** = the reviewer is stuck or confused and may reject under 2.1 · **WARN** = friction, unlikely to reject alone.

## Worker app (Hotel CRM Worker)

| # | Reviewer action | What happens | Mark |
|---|---|---|---|
| 1 | Launch after install | Login screen in about 8 s. The system **notification prompt appears over the login screen before sign-in**, with no in-app explanation (w03) | WARN (APPLE-16) |
| 2 | Sign in with worker@demo.com | Works. iOS "Save Password?" sheet (system) | – |
| 3 | Daily consent gate | **Not seen today**: consent for worker@demo.com was already granted at 00:15 Berlin by this run. On review day it appears first: the notice has placeholders ("[Name / …") and is German for every language | **BLOCK** (APPLE-3, F-001) |
| 4 | Home | "Upcoming shifts" shows **10 Feb, 9 Feb, 8 Feb 2027** (no year) and "5 Upcoming". **Today's shift is not on Home** (w05) | **STOP** (APPLE-W1) |
| 5 | Schedule tab | Same order, newest first from 10 Feb. **Today's shift is the last of about 53 cards** (w10). A reviewer told to "check in to today's shift" must scroll the whole list | **STOP** (APPLE-W1) |
| 6 | Check-in (location) | Not walked in this pass (needs today's shift opened). Purpose string names a "Verify Location" button that doesn't exist | WARN (APPLE-6) |
| 7 | Profile → Settings | Appearance, language, "Reset password". **No account deletion and no privacy-policy link** anywhere (w14) | **BLOCK** (APPLE-1, APPLE-2) |
| 8 | "Reset password" / "Forgot password?" | **Sends a real email to worker@demo.com.** demo.com is a real, third-party domain, and no demo-account suppression exists in the backend. Not tapped (it sends email) | WARN (APPLE-R1) |
| 9 | Orla | Reachable from every tab (floating button); covers list content on several screens | WARN (W-R20) |
| 10 | Sign out | Profile → Sign Out (3 taps, under the Orla button) | WARN (W-006) |

## Checker app (Hotel CRM Checker)

| # | Reviewer action | What happens | Mark |
|---|---|---|---|
| 1 | Launch after install | **Blank white screen for 6–12 s** (no splash, no spinner), then the login screen (c01, c02-3s/6s blank, c02-12s login) | **STOP** (APPLE-L1) |
| 2 | Login screen | "Hotel CRM / Checker Portal"; the Sign In button is white on white and looks disabled | WARN (UI-1) |
| 3 | Sign in, consent gate | Same consent notice as the worker app | **BLOCK** (APPLE-3) |
| 4 | Board / inspection | Photo is mandatory (enforced client and server); a reviewer must allow camera or photos. Rework needs notes | – |
| 5 | Settings | No account deletion, no privacy link | **BLOCK** (APPLE-1/2) |

## Manager app (Hotel CRM Manager)

| # | Reviewer action | What happens | Mark |
|---|---|---|---|
| 1 | Launch after install | **Blank white screen for over 8 s**, content by 13 s (m01, m02) | **STOP** (APPLE-L1) |
| 2 | Login screen | Different design from the other two apps (left-aligned, labels, no "Forgot password?"). Strings hard-coded English. Empty submit shows raw "Request body validation failed" | WARN (MA-2, MA-3) |
| 3 | Home as manager@demo.com | Hotel card has no hotel name; phone numbers unformatted (shots/manager/11-now.png) | WARN (MA-6) |
| 4 | Payslip requests | Rows show raw ids and REQUESTED/FULFILLED, no employee name | WARN (MA-11) |
| 5 | Orla | Quick chips are worker chips ("My contract", "My hours") | WARN (MA-23) |
| 6 | Profile | No account deletion (the manager app also *creates* staff accounts, which makes 5.1.1(v) stricter), no privacy link | **BLOCK** (APPLE-1/2) |

## Found in this pass (new)

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| APPLE-W1 | high | Worker Home and Schedule list future shifts newest-first. Home fetches `limit: 5` (`mobile/worker-app/src/app/(app)/index.tsx:65`) from an endpoint ordered `confirmed_at desc`, i.e. booking time, not shift day (`backend/src/modules/assignments/service.ts:483`; corrected 13:40 from :1585, which is calendar-entries), so Home shows the 5 furthest-off shifts, the "Upcoming" tile is capped at 5, and today's shift never appears. Schedule (`shifts.tsx:109`, limit 100) puts today last. Affects every worker with more than 5 future shifts | w05, w10; API: worker@demo.com has 53 CONFIRMED, today included |
| APPLE-K1 | medium (security) | **Session survives deleting the app.** The token is in the iOS Keychain, which iOS keeps across uninstall. A reinstalled worker app opened signed in as the previous user (w01, w02: w1201) with no sign-in. Matters on shared or handed-down phones. Fix: clear the stored token on the first launch after install (an install marker kept outside the Keychain) | w01, w02 |
| APPLE-L1 | medium | Blank white screen 6–12 s on launch in checker and manager (worker: login by 8 s). Reads as a hang to a reviewer (2.1). Verify on a device; likely the native splash hides before auth restore finishes | c01, c02-*, m01, m02 |
| APPLE-16 | low | Worker app asks for notification permission on the login screen, before sign-in, with no context | w03 |
| APPLE-R1 | medium | "Reset password" (Settings) and "Forgot password?" on the demo accounts send real email to a third-party domain (demo.com); no suppression exists for demo accounts | settings.tsx:41-53; no match for demo suppression in backend/src |
| MA-1 / CK-4 | **refuted** | The "◀ Hotel CRM Worker/Checker/Manager" label is the iOS system back-to-previous-app link shown when an app is opened from another app, not a header the app draws. Seen on cold launches (c01, m01, w01) | – |

## What the reviewer can't reach or would misread
- **The consent gate is daily.** Whoever reviews on a given day meets it first, and it is the most rejection-prone screen (placeholders, German only). The redesign queued for Plan 2 and the DPO text decision come before resubmission.
- **Onboarding gate:** the App Review worker account is past onboarding; a fresh account is not. The notes should say so (APPLE-4).
- **No sign-up path**: login-only apps need a line in the notes saying accounts are issued by the employer.

## Not exercised here
- Today's check-in with location on the App Review worker (location prompt wording seen only statically).
- The camera prompt in the checker app (no inspection walked as checker@demo.com; the inspection path was verified by API as chk121).
- Reset password / Forgot password (sends email).
- A physical device; launch timings are from the simulator.

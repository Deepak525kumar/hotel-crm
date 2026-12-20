# Manager app traversal (agent: manager), 2026-12-20

Status: STOPPED EARLY (blocked). Only the launch screen was reached.

## Coverage
- Launch / consent gate: visited (shots/manager/02-launch.png). Not signed in.
- All other screens (steps 1 to 3j): not reached.

## Element map
- Daily data-protection notice (consent gate): title, subtitle, "Notice version: v1" card with the DSGVO text. The card shows the same placeholder as F-001 ("[Name /" in §2 contact). Buttons below the fold, not visible in the shot.
- The top bar reads "Hotel CRM Checker" as the back label on a manager-app launch. Possibly stale from the checker app. Needs a clean relaunch to confirm.

## Findings
- MA-1 · consent gate · back label "Hotel CRM Checker" on the manager app · medium · inconsistency. Unconfirmed: may be a stale checker screen. Repro: relaunch manager app, compare header. Shot: shots/manager/02-launch.png. Related: CK-4, CR-10.
- Consent gate placeholder: known, see F-001 / WSTAFF-1. Not re-reported.

## Writes
None. Nothing was signed in or changed.

## Not exercised
- Sign-in, all routes, all flows (3a to 3j), sign-out: blocked. `xcrun simctl` calls (launch, io screenshot) repeatedly hung past the 120 s timeout, and one run of the Bash safety classifier returned no verdict. Needs a clean simulator (reboot or `simctl shutdown` and `boot`) before this traversal can be redone.

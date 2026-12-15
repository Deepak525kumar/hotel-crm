# Run log: 2026-12-15, room assignment, ideal time and earned time (scenario 30)

**Scope:** automated verification only. Scenario 30 has **not** been run live yet, either on the local stack with devices or in production.

## What ran

| Gate | Result |
|---|---|
| Backend real-Postgres: `housekeeping-assignment.db.test.ts` | 14/14 |
| Backend real-Postgres: `chatbot-room-assignment-tools.db.test.ts` | 12/12 |
| Backend unit: `earned-time.test.ts`, `chatbot-duration.test.ts` | pass |
| Orla routing check, run twice | 168/171, then 166/171 |
| Frontend: tsc, lint (0 errors), jest, `next build` | 322/322, build OK |
| Worker app: typecheck, lint (0 errors), jest | 496/496 |
| Checker app: typecheck, lint (0 errors), jest | 441/441 |
| Manager app: typecheck, lint (0 errors), jest | 290/290 |

**Routing check detail:**
- All 22 new cases routed in run 1.
- "which rooms are unassigned" missed once and moved between runs, so it is noise.
- The two repeat failures (S10 placement, "one checker picked") predate this feature.

## Defects found and fixed in this pass

- **Raw translation keys on screen** (owner report: the web board showed "roomPlan.loadTitle", "roomPlan.filter.all" and others).
  - Cause: keys were used before the catalogues had them. `locales.test.ts` only checks that the four catalogues agree with each other.
  - Fix: keys added to all 4 catalogues × 6 languages, and a new guard, `frontend/__tests__/locale-keys-used.test.ts`, which scans web and all three apps.
  - The same scan found two older screens showing raw keys: the leaderboard description (`analytics.leaderboardDescription`, whose `|| "fallback"` never runs because a missing key returns itself) and the rework notes field (`quality.reworkNotes`). Both are fixed.
- **Hardcoded "✓ Attendance Verified"** on the checker app record screen. It now uses `attendance.verifiedMark`.

## Code review (4 reviewers) -- fixed, each with a test that fails without the fix

- A manager re-clean of a finished room took the cleaner's earned minutes off a shift already over (earned was summed from `RoomDay.cleaned_by_id`, which re-clean clears). Earned time is now frozen on the cleaner's `RoomLog.ideal_minutes` (migration `20261215130000_room_log_ideal_minutes`, expand-only, with `down.sql`).
- Workers saw colleagues' actual minutes on the board; now only their own (checkers and managers see all).
- Orla duration parser: "1/2 Stunde" (60), "1:15 hours" (60), "drei viertel stunde" (15) and "half an hour and 15 minutes" (30) were wrong; fixed, and an unread digit now makes Orla ask.
- One failed poll wiped the worker's web board; the last good board now stays with the error above it.
- Smaller fixes: missing verbs added to tool descriptions; `my_rooms_today` overclaim removed; three weak Orla assertions tightened; two untested refusals now tested; the key guard fails instead of skipping on a wrong path.
- Not fixed (low): a millisecond window in `startRoom` between the stale-holder check and the claim; the claim's CAS still holds.

**Routing check after the description changes: NOT yet re-run.** Both attempts scored 12/175 and 9/175 because AWS credentials had expired (`sts get-caller-identity` failed), so nearly every model call failed. Re-run twice once credentials are renewed.

## Still to do

Run scenario 30 live, reading the rows back at every step.

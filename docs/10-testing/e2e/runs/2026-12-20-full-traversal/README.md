# Run log, 2026-12-20: full traversal of worker, checker and manager apps and web; web↔app; App Review pass

- **Environment: PRODUCTION** (deepcleaninghub.de, RDS, EC2 release d1b61dc9; backend identical to main 5eb4fd8d). Scenario 00 assumes a local stack, which this run is not.
- **Data:** seeded tenant `demo-20261220`: 100 fictional people (1 admin, 3 RMs, 8 managers, 11 checkers, workers, 5 edge users), 4 groups, 9 hotels, 152 rooms. Emails are `*@demo-20261220.invalid`. Seeded by `backend/src/scripts/seed-prod-demo.ts` after RDS snapshot `pre-demo-seed-20261220`. Torn down by `teardown-prod-demo.ts` (see write-ledger.md for status).
- **Apps:** 1.0.5 (6) on the iPhone 18 Pro Max simulator, driven by deep link plus screenshot, with Maestro 2.14 for taps. **Web:** headless Chromium.
- **Agents:** Haiku, at most 4 at once; orchestrated from the main session.
- **Not exercised:** anything that sends email; enhancement rating; a physical device.

## Files
| File | What |
|---|---|
| inventory.md | Static screen and button inventory (worker 24, checker 27, manager 36, web 44) |
| findings.md | **Confirmed findings, ranked** (start here) |
| findings-index.md | Every finding ID as found, wave by wave |
| apple-reviewer-path.md | Reviewer's path per app with interruptions marked; cold installs |
| web-vs-app.md | Feature matrix by role and surface, gaps, rule differences |
| review-security.md, review-consistency.md | Phase 3 reviews |
| review-backend-rootcause.md, review-mobile-rootcause.md | Root cause, fix, test and rollback per item |
| review-qa.md | NEW/KNOWN/REGRESSION classification, evidence strength, scenario updates |
| agent-*.md | Raw agent reports |
| write-ledger.md | Every production write and its undo |
| shots/ | Screenshots (worker, checker, manager, manager-rm, apple, web) |

## Outcome
About 110 new findings. Top items: consent notice placeholders and German-only text; no privacy link or account deletion; worker Home/Schedule hide today's shift; manager calendar empty above 100 placements; special-category fields in a manager response; cross-group leaderboard read; Orla wrong on "who works today"; session survives app deletion. Registered as rows 15–23 in `scenarios/08-known-gaps-and-next.md`. Fixes are planned in Plan 2 (pending owner approval).

## Screenshots are not committed

`shots/` (395 PNGs, ~74 MB) is kept on the auditing machine only and ignored by
`.gitignore` here. The repository is public, and the screenshots were taken on
production, some of them of exactly the cross-group views this audit reports as
leaks. The reports name each screenshot by path and describe what it showed.

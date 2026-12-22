# 2026-12-23 — Push 2 verification on production

- **Environment:** production (`deepcleaninghub.de`, RDS), seeded tenant `demo-20261220`. Not
  the local stack scenario 00 assumes.
- **Build under test:** backend `30c11328` (manual SSM deploy, `deploy.sh`), web from the same
  push via Vercel. Mobile: not under test here. The fixes ship in 1.0.6, which is not built yet.
- **Migration:** `20261223120000_account_deletion_request` applied after RDS snapshot
  `predeploy-30c113288b6a-20261222200823`.
- **Every write** is in `runs/2026-12-20-full-traversal/write-ledger.md` (rows dated 2026-12-22/23).
- **Rate:** at most 1 request per second, seeded `@demo-20261220.invalid` accounts only, never admin.

## Gates before the push (all on the pushed tree)

| Package | tsc | lint | tests |
|---|---|---|---|
| backend | clean | 0 errors | 5452 passed (`--runInBand`) |
| frontend | clean | 0 errors | 366 passed; `next build` ok |
| worker-app | clean | 0 errors | 537 passed |
| checker-app | clean | 0 errors | 486 passed |
| manager-app | clean | 0 errors | 354 passed |

The first full backend run found 3 failures, all caused by this batch and fixed before the push:
- the deletion service incremented `token_generation` directly, which breaks ADR-031 D-4 (it now
  uses `bumpTokenGeneration`);
- an extra argument on the admin delete path broke an exact-call assertion (the argument is now
  passed only on the self-requested path);
- `assignments-update-authz.test.ts` failed once and passed alone (23/23) and on the next full run.
  This is the shared-state flake `scripts/flake-hunt.sh` describes. It is not caused by this batch.

## Results (production)

| Check | Path | Result | Evidence |
|---|---|---|---|
| A4: today's shift first (w1201) | `GET /assignments?upcoming=true&limit=100` (the worker app's call) | **PASS**: the open 20 Dec check-in (IN_PROGRESS, by design), then 22 (today), 23, 24, 25, 26 Dec | API-RESPONSE |
| C1: whole calendar (rm2) | `GET /assignments/calendar-entries`, every page | **PASS (server half)**: 3 pages, 250 entries, 20 today. The client paging is covered by `calendar-entries-paging.test.ts` | API-RESPONSE |
| C5: one "open requests" (mgr12, Demo Alsterhof) | `/work-requests?live=true`, `/analytics/stats`, `/analytics/hotel-summary/:id` | **PASS**: 3 = 3 = 3 | API-RESPONSE |
| C2/D24: "who is working today?" (mgr12) | Orla, EN and DE in fresh conversations | **PASS**: only 22 Dec rows, no cancelled shifts. The German question got German dates ("am Di. 22. Dez.") | API-RESPONSE (reply text) |
| C6: zero-reach broadcast (mgr12) | `POST /work-requests/broadcasts`, 1× CLEANER | **PASS**: 201, `eligible_count: 0`. Cancelled; read back CANCELLED | API + DATA-LAYER |
| A3: account deletion (w1301 → mgr13; mgr21 outside the group) | `POST /users/me/deletion-request`, `GET /users/deletion-requests`, `POST …/:id/complete` | **PASS**: filed 201 REQUESTED. Old token 401. Sign-in refused (403). mgr21 does not see it and gets 403 on complete. mgr13 sees it and completes it (200) | API + DATA-LAYER: User `is_active=false`, `deleted_at` set, `token_generation` 2; EmploymentRecord DELETED; request COMPLETED, `completed_by` mgr13 |

## Knowingly untested here

- **Every mobile screen change** (A4/C1 client halves, deletion screens, FHM names, the APPLE-16
  prompt timing, Sign Out on the consent gate, install-marker sign-out). They ship in 1.0.6. Only
  component tests cover them until the cold-install pass in `apple-reviewer-path.md` runs on a
  1.0.6 build.
- **Web deletion-requests page in a browser.** Covered by `DeletionRequestsPage.test.tsx`; not
  opened on the Vercel deployment.
- **Orla reply count line and RM multi-hotel phrasing (RM-ORLA-1):** only mgr12 (one hotel) was asked.
- **`chatbot-routing-check.ts`** was not re-run: this batch changed no tool description or prompt.
- **Consent v2 / privacy page (A1/A2):** not built. The draft waits on the owner.
- **APPLE-8** (manager-app location plist keys): needs a prebuild to check.

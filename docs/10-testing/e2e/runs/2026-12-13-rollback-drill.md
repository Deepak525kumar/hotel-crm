# 2026-12-13 — Rollback infrastructure and production drill

Owner rule of the day: every change must be reversible before it is made.
Runbook: [`docs/ops/ROLLBACK.md`](../../../ops/ROLLBACK.md).

## What was built

- `deploy.sh`: releases in `/home/ubuntu/releases/<sha>` (last 5), copied
  into `backend/dist`; RDS snapshot before any deploy with pending migrations,
  refusing to migrate without one; `checkout -B main` so a rolled-back host
  reattaches.
- `rollback.sh` (stable copy in `/home/ubuntu/releases/`), `env-edit.sh`,
  `migration-reversibility.test.ts`.
- AWS: inline policy `HotelCRMPredeploySnapshot` on `SSMInstanceRole`
  (`rds:CreateDBSnapshot`/`AddTagsToResource` on `hotel-crm-postgres` and
  `snapshot:predeploy-*`, `rds:DescribeDBSnapshots`). Before: three inline
  policies (`HotelCRMChatbotMantleInference`, `HotelCRMS3Access`,
  `S3ImmutableBackupAccess`) + `AmazonSSMManagedInstanceCore`. **Undo:**
  `aws iam delete-role-policy --role-name SSMInstanceRole --policy-name HotelCRMPredeploySnapshot`.
- Host: `/home/ubuntu/.deploy.env` = `RDS_INSTANCE_ID=hotel-crm-postgres`
  (new file; undo: delete it — deploys with pending migrations then refuse).

## Results

| Check | Result |
|---|---|
| Simulation (Ubuntu container, stubbed npx/pm2/aws, real git) | adopt old build, refuse without snapshot target, snapshot, rollback, failed-health restore, roll forward, keep 5: all pass |
| Backend gates at `acc8fc84` | tsc clean, lint 0 errors, 4969 tests pass |
| Deploy `acc8fc84` (symlinked dist) | **API down ~3 min**, `ERR_MODULE_NOT_FOUND`: Node resolves imports from the real path, which has no `node_modules`. `rollback.sh`'s health-check restore fired correctly. Restored by hand (copied the release into a real `backend/dist`). |
| Deploy `3c541d29` (copies) | healthy, `backend/dist` real dir |
| Rollback to `5d70ffdf` | 13 s, `ready` 200, chatbot 401, git at `5d70ffdf` |
| Roll forward to `3c541d29` | first try failed (old commit has no `rollback.sh`); with the script from git: healthy. Fixed by the stable copy. |
| Snapshot path on the real host | **not exercised** — no migration was pending. The host can call `DescribeDBSnapshots`; `CreateDBSnapshot` will first run on the next migrating deploy (step 1 of the room board). |

## Open finding, NOT caused by this work, needs the owner

`https://deepcleaninghub.de/api/*` (the web app's Vercel rewrite to
`BACKEND_INTERNAL_URL`) **times out (30 s, then 502)**, while
`https://api.deepcleaninghub.de` (used by all mobile apps) and the host
through nginx answer 200. A 30-second hang is a dropped connection, which
matches the security-group change of 2026-12-11 that closed port 3001 —
if `BACKEND_INTERNAL_URL` is `http://<ec2-ip>:3001`, the web app's API calls
have failed since then. No before-state of that security group was saved
(the gap today's rule closes). Fix options, owner's call:
1. **Set Vercel `BACKEND_INTERNAL_URL` to `https://api.deepcleaninghub.de`**
   and redeploy the web app (keeps 3001 closed; recommended).
2. Reopen 3001 (`authorize-security-group-ingress … 3001 0.0.0.0/0`) —
   undoes the hardening; the automated attempt was blocked pending approval.

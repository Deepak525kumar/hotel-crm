# Rollback runbook

**Owner rule, 2026-12-13: every change, anywhere (code, database, EC2, AWS,
Vercel, mobile), is made reversible before it is made, and names its
rollback.** This file is how. A change whose undo is not in here, or in its
own run log, is not ready to ship.

Production: API + worker on EC2 `i-00a27148d4660cb45` (eu-central-1, SSM
only: ports 22 and 3001 are closed), Postgres on RDS, web on Vercel,
mobile through the stores (no OTA yet).

## Which one do I need?

| Symptom after a change | Section | Time |
|---|---|---|
| API errors / wrong behaviour after a backend deploy | Backend code | ~1 min |
| A migration damaged data or the schema | Database | minutes to an hour |
| Something broke after an `.env` edit | EC2 `.env` | seconds |
| Web app broken after a push | Web (Vercel) | instant |
| A new mobile feature misbehaves in the field | Mobile | instant (server switch) |
| A security group, IAM, secret or bucket change broke something | AWS / GitHub settings | per change |

## Backend code

Each deploy goes into `/home/ubuntu/releases/<sha>/dist`; `backend/dist` is
a real-directory copy of the live one (never a symlink: Node resolves imports from the real path, and a symlinked dist found no node_modules and took the API down on 2026-12-13); the last 5 releases are kept
([`deploy.sh`](../../deploy.sh)). [`rollback.sh`](../../rollback.sh) points it
back and reloads pm2, restoring the previous build by itself if the health
check fails. It never touches the database.

From a laptop (AWS login required). `run` ships the command base64-encoded,
so quotes and `$` inside it survive SSM, JSON and the shell unchanged:

```bash
run() {  # run a command on the host as ubuntu in the app directory, print the output
  local b64; b64=$(printf 'cd /home/ubuntu/apps/hotel-crm && %s\n' "$1" | base64 | tr -d '\n')
  local cid; cid=$(aws ssm send-command --region eu-central-1 --instance-ids i-00a27148d4660cb45 \
    --document-name AWS-RunShellScript --timeout-seconds 1800 \
    --parameters "commands=[\"echo $b64 | base64 -d | sudo -u ubuntu bash -l\"]" \
    --query Command.CommandId --output text)
  until s=$(aws ssm get-command-invocation --region eu-central-1 --command-id "$cid" \
      --instance-id i-00a27148d4660cb45 --query Status --output text 2>/dev/null) &&
      [[ $s =~ ^(Success|Failed|Cancelled|TimedOut)$ ]]; do sleep 5; done
  aws ssm get-command-invocation --region eu-central-1 --command-id "$cid" \
    --instance-id i-00a27148d4660cb45 --query '[Status,StandardOutputContent,StandardErrorContent]' --output text
}
RB=/home/ubuntu/releases/rollback.sh   # outside the checkout, so it survives any rollback
run "$RB --list"               # * marks the live release
run "$RB"                      # back one release
run "$RB 5d70ffdf"             # or to a named one (also how you roll forward)
```

Deploys and rollbacks take a lock (`/home/ubuntu/.deploy.lock`), so one
cannot run over another. A deploy whose build fails its health check
**rolls itself back** to the release that was live and fails; check the
output for "Rolling back to".

Then check: `curl -s https://deepcleaninghub.de/api/v1/health/ready` and,
when the chatbot matters, `/api/v1/chatbot/commands` answers 401.

**Roll forward** = `$RB <newer sha>` while that release is kept, or deploy
again. A deploy needs the CI-built artifact staged (deploy.yml, or the
manual S3 + SSM steps in the run logs); without it `deploy.sh` builds on the
host, which needs dev dependencies on a 1.9 GB machine — avoid. While on a rolled-
back release the host's git is on a detached HEAD at that sha; that is
expected.

If the release you need has aged out (only 5 kept), deploy that commit the
normal way from a worktree build.

## Database

Two layers, in the order you reach for them:

1. **Code rollback first.** Migrations are *expand-only*
   ([`migration-reversibility.test.ts`](../../backend/src/__tests__/migration-reversibility.test.ts)
   fails any that drops, renames, retypes, truncates, or adds a NOT NULL column
   without a default), so the previous build runs on the new schema. Rolling the
   code back is almost always enough; the new tables or columns sit unused.
   Destructive changes go in a later *contract* migration, marked by a
   `CONTRACT` file in its folder that says why the old code is gone.
2. **Undo the migration by hand** with its `down.sql`, only if the schema
   itself must go. Over SSM on the host:
   ```bash
   run 'set -a; . backend/.env; set +a; psql "${DATABASE_URL%%\?*}" -v ON_ERROR_STOP=1 -f backend/prisma/migrations/<name>/down.sql'
   run 'set -a; . backend/.env; set +a; psql "${DATABASE_URL%%\?*}" -c "DELETE FROM _prisma_migrations WHERE migration_name='"'"'<name>'"'"'"'
   ```
   (the `?schema=` suffix must be stripped for psql; see the production-DB
   memory note). Test the same `down.sql` on local Postgres first.
3. **Snapshot restore** — last resort, for data damage. `deploy.sh` takes
   `predeploy-<sha12>-<UTC time>` of `$RDS_INSTANCE_ID` before any deploy
   that has pending migrations, and refuses to migrate if it cannot. Restore
   creates a *new* instance; point the host's `DATABASE_URL` at it with
   `env-edit.sh` and reload pm2, then retire the old one:
   ```bash
   aws rds describe-db-snapshots --region eu-central-1 --query 'DBSnapshots[?starts_with(DBSnapshotIdentifier,`predeploy-`)].[DBSnapshotIdentifier,SnapshotCreateTime]' --output table
   aws rds restore-db-instance-from-db-snapshot --region eu-central-1 \
     --db-snapshot-identifier <snap> --db-instance-identifier <db>-restored \
     --db-subnet-group-name <same as original> --vpc-security-group-ids <same as original>
   ```
   Everything written after the snapshot is lost from the restored copy:
   decide with the owner before doing this. RDS automated backups
   (point-in-time) are a further fallback.

### A migration failed

`prisma migrate deploy` stops at the failing migration and records it as
failed; every later deploy then refuses (P3009) until it is resolved. The
old build keeps running throughout (migrations run before the swap), and a
snapshot was taken before it started.
1. See what happened: `run 'cd backend && npx --no-install prisma migrate status'`.
2. Undo whatever part applied with that migration's `down.sql` (section 2
   above), then mark it rolled back:
   `run 'cd backend && npx --no-install prisma migrate resolve --rolled-back <name>'`.
3. Fix the migration in the repo, push, deploy again.

## EC2 `.env`

The production `backend/.env` exists only on the host. Never edit it
without a backup; [`env-edit.sh`](../../env-edit.sh) makes one first (last
20 kept, in `/home/ubuntu/env-backups`, mode 600; run as ubuntu only):

```bash
run 'printf "%s\n" 400 | ./env-edit.sh set CHATBOT_DAILY_CAP'   # NON-secret values only
run './env-edit.sh list'
run './env-edit.sh restore'      # newest backup (the replaced file is backed up too)
run 'pm2 reload ecosystem.config.js --env production --update-env'
```

**Secrets never go through `run`/send-command**: the command text is kept in
SSM history. Open an interactive session and type the value at the hidden
prompt:

```bash
aws ssm start-session --region eu-central-1 --target i-00a27148d4660cb45
sudo -u ubuntu bash -l
cd /home/ubuntu/apps/hotel-crm && ./env-edit.sh set JWT_SECRET    # prompts, input hidden
```

Host-only deploy settings live in `/home/ubuntu/.deploy.env`
(`RDS_INSTANCE_ID=...`), not in the app's `.env`.

## Web (Vercel)

A push to `main` deploys. To undo: Vercel dashboard → the project →
Deployments → the last good one → **Promote to Production** (instant, no
build). Then revert the commit on `main`, or the next push re-deploys the
bad code.

## Mobile

Installed binaries cannot be rolled back, and there is no OTA yet. So every
new mobile flow ships behind a **server-side switch** the apps read at
launch (`FEATURE_*` in the host `.env`, exposed on `/api/v1/features`); off
means the apps show the previous screens. Turning one off is an `env-edit.sh`
change plus a pm2 reload. The backend keeps the old endpoints while any
installed version still calls them. *First switch: `FEATURE_ROOM_BOARD`,
added with the room board (see `docs/implementation/ROOM_BOARD_PLAN.md`).*

## AWS / GitHub settings

Before changing a security group, IAM role/policy, GitHub secret, bucket
policy or similar: save the current state (`aws ... describe-*` / `get-*`
output) to the run log of that change, and write the exact undo command
next to it. Examples already done this way: the security-group rules closed
on 2026-12-11, the OIDC deploy role.

## Drill record

| Date | What | Result |
|---|---|---|
| 2026-12-13 | Production: deploy `3c541d29`, `rollback.sh 5d70ffdf` (13 s, ready 200, chatbot 401), roll forward to `3c541d29` (healthy, git followed both ways, `backend/dist` a real dir) | **Pass.** Found: rolling back to a commit without `rollback.sh` leaves no script to roll forward with; fixed by the copy in `/home/ubuntu/releases/`. |
| 2026-12-13 | Incident during the first attempt: the symlinked `dist` (`acc8fc84`) gave ERR_MODULE_NOT_FOUND, API down ~3 min until restored by hand; the rollback health-check restore worked as designed | Fixed in `3c541d29` (copies, not symlinks) |
| 2026-12-13 | After hardening (`5c500ff3`): runbook `run()` used verbatim (quotes and `$` intact); `rollback.sh 3b8ef4c0` 14 s, healthy; forward to `5c500ff3`, healthy, lock file created, git followed | **Pass.** Health-gate auto-rollback, deploy lock, failed-install restore verified in the container simulation, not on production (would need a deliberately broken build). |

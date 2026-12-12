#!/bin/bash
set -Eeuo pipefail

echo "===== Starting Deployment ====="

cd /home/ubuntu/apps/hotel-crm
RELEASES="${RELEASES:-/home/ubuntu/releases}"
DEPS_STAMP="$RELEASES/.deps-installed"

# One deploy/rollback/env edit at a time (hardening review 2026-12-13): two
# overlapping runs interleaved `git checkout -f`, the staged-dist move and
# the dist swap. Taken before the re-exec below; the descriptor survives exec.
if [ -z "${DEPLOY_REEXEC:-}" ]; then
  exec 9>/home/ubuntu/.deploy.lock
  flock -w 600 9 || { echo "Another deploy/rollback/env edit is running." >&2; exit 1; }
fi

echo "Fetching latest code..."
PREV=$(git rev-parse HEAD)
git fetch origin
# checkout -B rather than reset --hard: after a rollback the repository sits
# on a detached HEAD at the old release, and a reset would keep it detached
# with `main` left behind. This puts `main` back on origin/main either way.
git checkout -q -f -B main origin/main

# Self-modifying-script guard: this script just rewrote the very file bash
# is currently interpreting (git reset --hard above can change this file's
# own content/size). A plain `./deploy.sh` invocation reads the script
# incrementally by byte offset as it executes, NOT fully into memory up
# front -- so any line after the reset can be read from the wrong offset
# into the NEW file content, silently running stale bytes left over from
# whatever this file used to contain (this is exactly how a since-removed
# Playwright/Chromium install step from an old revision of this script kept
# reappearing in deploy logs long after it was deleted from every branch).
# DEPLOY_REEXEC breaks the read/execute loop: re-invoke the freshly-checked-
# out file as a brand new process, which opens and reads it cleanly from
# byte zero, then let that process finish the rest of the deployment.
if [ -z "${DEPLOY_REEXEC:-}" ]; then
  exec env DEPLOY_REEXEC=1 DEPLOY_PREV_SHA="$PREV" bash "$0" "$@"
fi

NEW=$(git rev-parse HEAD)
# The release that is LIVE, not git's previous HEAD: a deploy that failed
# after the checkout (npm ci, a refused migration) has already moved git
# forward, so on a retry HEAD-before-this-run is this very commit.
LIVE=$(cat "$RELEASES/CURRENT" 2>/dev/null || echo "$DEPLOY_PREV_SHA")

# Host-only deploy settings, parsed, never sourced: this script may run as
# root via SSM, and a sourced file would execute whatever it contains.
RDS_INSTANCE_ID=$(sed -n 's/^RDS_INSTANCE_ID=\([A-Za-z0-9-]*\)$/\1/p' /home/ubuntu/.deploy.env 2>/dev/null | tail -1 || true)

# Where deploy.yml stages the CI-built backend/dist. Outside the working
# tree so `git checkout -f` above can never touch it.
STAGED_DIST="${STAGED_DIST:-/home/ubuntu/deploy-staging/dist}"

# Refuse to start a deploy that cannot finish: a release copy, the dist
# swap and possibly an npm install all need room.
AVAIL_KB=$(df -Pk "$RELEASES" 2>/dev/null | awk 'NR==2 {print $4}' || df -Pk . | awk 'NR==2 {print $4}')
[ "${AVAIL_KB:-0}" -gt 1048576 ] || { echo "ERROR: less than 1 GB free on disk; refusing to deploy." >&2; exit 1; }

# Install the BACKEND workspace's PRODUCTION dependencies only.
#
# This was a bare `npm ci` from the repo root, which in an npm-workspaces
# monorepo installs every workspace: backend + frontend (Next.js) + both
# Expo/React Native mobile apps, dev dependencies included. Measured on this
# host: 1.5 GB of node_modules, 849 hoisted packages, on a 1.9 GB box -- and
# the peak RSS during the install itself (~1.27 GB) is what drove the machine
# a gigabyte into swap on every deploy and got `npm ci` OOM-killed outright
# on 2026-08-03. None of it was ever needed here: the frontend runs on Vercel
# and the mobile apps ship through EAS/the daiwi portal. This host only ever
# runs backend/dist.
#
# Measured tree sizes: 1396 packages (what this used to install) -> 196
# (backend, production only). `--include-workspace-root` is deliberately NOT
# passed: the root package.json carries expo/react/react-native as its own
# production dependencies, so including it would pull the mobile tree back in.
# Compared against what is INSTALLED (a stamp written only after a
# successful install), not against git's previous HEAD: a retry after a
# failed install used to see no diff and skip it (hardening review).
WANT_DEPS="$(git rev-parse "$NEW":package-lock.json)-$(git rev-parse "$NEW":backend/package.json)"
if [ "$(cat "$DEPS_STAMP" 2>/dev/null)" != "$WANT_DEPS" ]; then
    echo "Dependencies differ from what is installed. Installing production dependencies..."
    rm -f "$DEPS_STAMP"
    npm ci --omit=dev --workspace backend
    mkdir -p "$RELEASES" && echo "$WANT_DEPS" > "$DEPS_STAMP"
else
    echo "Dependencies unchanged. Skipping npm ci."
fi

# Prisma stays on the HOST deliberately, both steps:
#   - `generate` produces a platform-specific query-engine binary, so it must
#     run where the code will actually execute. CI builds on Node 20 while
#     this host runs Node 22 (see deploy.yml's own note) -- generating here
#     removes that mismatch as a source of "Unable to require query engine"
#     failures entirely, rather than relying on the two staying compatible.
#   - `migrate deploy` needs live database connectivity, which this host has
#     and GitHub's runners do not (RDS is not publicly reachable).
# Neither is memory-heavy; neither is what the OOM kill was about.
echo "Generating Prisma client..."
cd backend
npx --no-install prisma generate

# Snapshot the database before applying any migration (owner rule
# 2026-12-13: every change must be reversible). RDS's daily backup can be a
# day old. Only when something is pending; if the snapshot cannot be taken
# the deploy STOPS before migrating and the old build keeps running.
# `migrate status` also fails for drift or a failed migration -- that takes
# a snapshot too (harmless) and `migrate deploy` then refuses; recovery is in
# docs/ops/ROLLBACK.md, "A migration failed".
if ! npx --no-install prisma migrate status >/dev/null 2>&1; then
    if [ -n "$RDS_INSTANCE_ID" ]; then
        SNAP="predeploy-${NEW:0:12}-$(date -u +%Y%m%d%H%M%S)"
        echo "Pending migrations -- snapshotting $RDS_INSTANCE_ID as $SNAP..."
        aws rds create-db-snapshot --region eu-central-1 \
            --db-instance-identifier "$RDS_INSTANCE_ID" --db-snapshot-identifier "$SNAP" >/dev/null
        aws rds wait db-snapshot-available --region eu-central-1 --db-snapshot-identifier "$SNAP"
        echo "Snapshot $SNAP ready."
    else
        echo "ERROR: migrations are pending but RDS_INSTANCE_ID is not set in /home/ubuntu/.deploy.env; refusing to migrate without a snapshot." >&2
        exit 1
    fi
fi

echo "Running migrations..."
npx --no-install prisma migrate deploy
cd ..

# Release directories (owner rule 2026-12-13: every change must be reversible).
#
# Each build lives in $RELEASES/<sha>/dist and the live one is COPIED into
# backend/dist (13 MB); pm2's script path (./backend/dist/server.js) is
# unchanged. rollback.sh copies an earlier release back. The last 5 are kept.
#
# NOT a symlink. That was tried first, on 2026-12-13, and took the API down
# for ~3 minutes: Node resolves imports from a file's REAL path, so code under
# /home/ubuntu/releases/... found no node_modules (ERR_MODULE_NOT_FOUND).
#
# The CI artifact is taken when present; otherwise it falls back to building
# on the host, which needs devDependencies (typescript) the production
# install omits -- still backend-scoped, never the whole monorepo.
REL="$RELEASES/$NEW"
mkdir -p "$RELEASES"
# Built into $REL.new and renamed, so redeploying the LIVE sha never deletes
# the live release before its replacement exists.
rm -rf "$REL.new" && mkdir -p "$REL.new"
if [ -d "$STAGED_DIST" ]; then
    echo "Installing CI-built application from $STAGED_DIST into $REL..."
    mv "$STAGED_DIST" "$REL.new/dist"
    rmdir "$(dirname "$STAGED_DIST")" 2>/dev/null || true
else
    echo "WARNING: no staged build at $STAGED_DIST -- building on the host (fallback)."
    npm ci --workspace backend
    rm -f "$DEPS_STAMP"   # dev deps now installed: next deploy reinstalls production-only
    rm -rf backend/dist
    npm run build --workspace backend
    cp -a backend/dist "$REL.new/dist"
fi
printf 'sha=%s\ndeployed_at=%s\nprevious=%s\nlock=%s\n' "$NEW" "$(date -u +%FT%TZ)" "$LIVE" \
    "$(git rev-parse "$NEW":package-lock.json)" > "$REL.new/RELEASE"
rm -rf "$REL" && mv "$REL.new" "$REL"

# The first deploy under this scheme keeps the build it replaces as a
# release too, so the very first rollback has somewhere to go.
if [ ! -e "$RELEASES/CURRENT" ] && [ -d backend/dist ] && [ "$LIVE" != "$NEW" ] && [ ! -e "$RELEASES/$LIVE" ]; then
    mkdir -p "$RELEASES/$LIVE" && cp -a backend/dist "$RELEASES/$LIVE/dist"
    printf 'sha=%s\nlock=%s\nnote=adopted from the pre-release-directory layout\n' "$LIVE" \
        "$(git rev-parse "$LIVE":package-lock.json 2>/dev/null || echo unknown)" > "$RELEASES/$LIVE/RELEASE"
fi

# Swap in by rename, so pm2 never sees a half-copied directory.
rm -rf backend/dist.next backend/dist.old
cp -a "$REL/dist" backend/dist.next
[ -e backend/dist ] && mv backend/dist backend/dist.old
mv backend/dist.next backend/dist
rm -rf backend/dist.old
# CURRENT names what is running from here on -- written before the health
# gate, so an automatic rollback below sees NEW as live and LIVE as target.
echo "$NEW" > "$RELEASES/CURRENT"

# A copy of rollback.sh outside the checkout: rolling back to a commit that
# predates (or changed) rollback.sh would otherwise leave no way forward.
cp rollback.sh "$RELEASES/rollback.sh"

echo "Restarting ecosystem..."
pm2 reload ecosystem.config.js --env production --update-env

# Health gate (hardening review 2026-12-13): this used to print "Deployment
# Successful" whatever the new build did, which is how the symlink outage
# ran for three minutes. Now an unhealthy build is rolled back to the live
# release automatically and the deploy fails.
if ! curl --retry 15 --retry-delay 2 --retry-connrefused -fsS http://localhost:3001/api/v1/health/ready >/dev/null; then
    echo "ERROR: ${NEW:0:12} is not healthy after reload." >&2
    if [ -d "$RELEASES/$LIVE/dist" ] && [ "$LIVE" != "$NEW" ]; then
        echo "Rolling back to ${LIVE:0:12}..." >&2
        DEPLOY_LOCK_HELD=1 "$RELEASES/rollback.sh" "$LIVE" || true
    fi
    exit 1
fi
pm2 save

# Keep the 5 newest releases; never delete the live one or the one before it.
ls -1t "$RELEASES" | grep -E '^[0-9a-f]{40}$' | tail -n +6 | while read -r old; do
    [ "$old" = "$NEW" ] || [ "$old" = "$LIVE" ] || rm -rf "${RELEASES:?}/$old"
done

echo "===== Deployment Successful ====="

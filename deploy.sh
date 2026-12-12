#!/bin/bash
set -euo pipefail

echo "===== Starting Deployment ====="

cd /home/ubuntu/apps/hotel-crm

echo "Fetching latest code..."

PREV=$(git rev-parse HEAD)

git fetch origin
# checkout -B rather than reset --hard: after a rollback.sh the repository sits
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

PREV="$DEPLOY_PREV_SHA"

# Host-only deploy settings (RDS_INSTANCE_ID for the pre-migration snapshot).
# Kept out of backend/.env on purpose: that file is the app's runtime config.
# shellcheck disable=SC1091
[ -f /home/ubuntu/.deploy.env ] && . /home/ubuntu/.deploy.env
NEW=$(git rev-parse HEAD)

# Where deploy.yml rsyncs the CI-built backend/dist before invoking this
# script. Kept outside the repo working tree so `git reset --hard` above can
# never touch it.
STAGED_DIST="${STAGED_DIST:-/home/ubuntu/deploy-staging/dist}"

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
if ! git diff --quiet "$PREV" "$NEW" -- package-lock.json backend/package.json; then
    echo "Lockfile or backend manifest changed. Installing production dependencies..."
    npm ci --omit=dev --workspace backend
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
# 2026-12-13: every change must be reversible). Until then a bad migration
# had no way back at all: the 82 migrations are forward-only, and RDS's daily
# automated backup can be up to a day old. Only taken when something is
# actually pending, so an ordinary code deploy costs nothing. If the snapshot
# cannot be taken, the deploy STOPS before migrating -- the old build keeps
# running untouched. Undo: docs/ops/ROLLBACK.md, "Database".
if ! npx --no-install prisma migrate status >/dev/null 2>&1; then
    if [ -n "${RDS_INSTANCE_ID:-}" ]; then
        SNAP="predeploy-${NEW:0:12}-$(date -u +%Y%m%d%H%M)"
        echo "Pending migrations -- snapshotting $RDS_INSTANCE_ID as $SNAP..."
        aws rds create-db-snapshot --region eu-central-1 \
            --db-instance-identifier "$RDS_INSTANCE_ID" --db-snapshot-identifier "$SNAP" >/dev/null
        aws rds wait db-snapshot-available --region eu-central-1 --db-snapshot-identifier "$SNAP"
        echo "Snapshot $SNAP ready."
    else
        echo "ERROR: migrations are pending but RDS_INSTANCE_ID is not set; refusing to migrate without a snapshot." >&2
        exit 1
    fi
fi

echo "Running migrations..."
npx --no-install prisma migrate deploy

cd ..

# Release directories (owner rule 2026-12-13: every change must be reversible).
#
# This used to `rm -rf backend/dist` and move the new build over it, so the
# previous build was gone the moment a deploy started and "roll back" meant
# rebuilding an old commit by hand. Now each build lives in
# $RELEASES/<sha>/dist and the live one is COPIED into backend/dist (13 MB);
# pm2's script path (./backend/dist/server.js) is unchanged. rollback.sh
# copies an earlier release back and reloads pm2. The last 5 are kept.
#
# NOT a symlink. That was tried first, on 2026-12-13, and took the API down
# for ~3 minutes: Node resolves imports from a file's REAL path, so code under
# /home/ubuntu/releases/... found no node_modules (ERR_MODULE_NOT_FOUND).
#
# The CI artifact is taken when present; otherwise it falls back to building
# on the host. That fallback needs devDependencies (typescript) the
# production install omits, hence the extra install on that path only --
# still backend-scoped (595 packages), never the full 1396-package monorepo.
RELEASES="${RELEASES:-/home/ubuntu/releases}"
REL="$RELEASES/$NEW"
mkdir -p "$RELEASES"
rm -rf "$REL" && mkdir -p "$REL"
if [ -d "$STAGED_DIST" ]; then
    echo "Installing CI-built application from $STAGED_DIST into $REL..."
    mv "$STAGED_DIST" "$REL/dist"
    rmdir "$(dirname "$STAGED_DIST")" 2>/dev/null || true
else
    echo "WARNING: no staged build at $STAGED_DIST -- building on the host (fallback)."
    npm ci --workspace backend
    rm -rf backend/dist
    npm run build --workspace backend
    cp -a backend/dist "$REL/dist"
fi
# "previous" = the release that was LIVE, not git's previous HEAD: a deploy
# that failed after the checkout (e.g. refused to migrate) has already moved
# git forward, so HEAD-before-this-run can be this very commit.
LIVE=$(cat "$RELEASES/CURRENT" 2>/dev/null || echo "$PREV")
printf 'sha=%s\ndeployed_at=%s\nprevious=%s\nlock=%s\n' "$NEW" "$(date -u +%FT%TZ)" "$LIVE" \
    "$(git rev-parse "$NEW":package-lock.json)" > "$REL/RELEASE"

# The first deploy under this scheme keeps the build it replaces as a
# release too, so the very first rollback has somewhere to go.
if [ -d backend/dist ] && [ "$PREV" != "$NEW" ] && [ ! -e "$RELEASES/$PREV" ] && [ ! -e "$RELEASES/CURRENT" ]; then
    mkdir -p "$RELEASES/$PREV" && cp -a backend/dist "$RELEASES/$PREV/dist"
    printf 'sha=%s\nlock=%s\nnote=adopted from the pre-release-directory layout\n' "$PREV" \
        "$(git rev-parse "$PREV":package-lock.json)" > "$RELEASES/$PREV/RELEASE"
fi
# Swap in by rename, so pm2 never sees a half-copied directory.
rm -rf backend/dist.next backend/dist.old
cp -a "$REL/dist" backend/dist.next
[ -e backend/dist ] && mv backend/dist backend/dist.old
mv backend/dist.next backend/dist
rm -rf backend/dist.old
echo "$NEW" > "$RELEASES/CURRENT"
# A copy of rollback.sh outside the checkout: rolling back to a commit that
# predates (or changed) rollback.sh would otherwise leave no way forward --
# the 2026-12-13 drill hit exactly that ("./rollback.sh: No such file").
cp rollback.sh "$RELEASES/rollback.sh"

# Keep the 5 newest releases; never delete the live one.
ls -1t "$RELEASES" | grep -E '^[0-9a-f]{40}$' | tail -n +6 | while read -r old; do
    [ "$old" = "$NEW" ] || rm -rf "${RELEASES:?}/$old"
done

echo "Restarting ecosystem..."
pm2 reload ecosystem.config.js --env production --update-env

pm2 save

echo "===== Deployment Successful ====="

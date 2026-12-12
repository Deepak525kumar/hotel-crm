#!/bin/bash
# Roll the backend back to an earlier release (owner rule 2026-12-13: every
# change must be reversible). Run on the EC2 host as ubuntu, or over SSM:
#
#   (use /home/ubuntu/releases/rollback.sh -- it survives rolling back to a
#    commit without this file; deploy.sh refreshes it)
#   ./rollback.sh            # to the release before the live one
#   ./rollback.sh <sha>      # to a named release (see ./rollback.sh --list)
#   ./rollback.sh --list
#
# What it does: checks the repository out at that commit (so git, the
# lockfile, the Prisma schema and the running build all agree -- a deploy
# once left git on the old commit with a new build, and nobody could tell
# what was running), reinstalls dependencies only if the lockfile differs,
# regenerates the Prisma client, copies that release into backend/dist
# (a real directory: see deploy.sh on why not a symlink) and reloads pm2. If
# the health check then fails, it puts the previous build back.
#
# What it does NOT do: touch the database. Migrations are expand-only
# (docs/ops/ROLLBACK.md), so the older build runs against the newer schema.
# A schema rollback is a separate, deliberate step in that runbook.
#
# The next ./deploy.sh resets to origin/main again, so rolling forward is
# just deploying (or ./rollback.sh <newer sha>).
set -euo pipefail
# `git checkout` below rewrites this very file, and bash reads a script by
# byte offset as it runs (see deploy.sh's DEPLOY_REEXEC note). Run from a
# private copy so the checkout can never change the code being executed.
if [ -z "${ROLLBACK_COPY:-}" ]; then
    copy=$(mktemp /tmp/rollback.XXXXXX.sh); cp "$0" "$copy"
    exec env ROLLBACK_COPY=1 bash "$copy" "$@"
fi
cd /home/ubuntu/apps/hotel-crm
RELEASES="${RELEASES:-/home/ubuntu/releases}"
CURRENT=$(cat "$RELEASES/CURRENT")

if [ "${1:-}" = "--list" ]; then
    for d in $(ls -1t "$RELEASES" | grep -E '^[0-9a-f]{40}$'); do
        mark=" "; [ "$d" = "$CURRENT" ] && mark="*"
        echo "$mark $d  $(git log -1 --format='%cs %s' "$d" 2>/dev/null | cut -c1-70)"
    done
    exit 0
fi

TARGET="${1:-}"
if [ -z "$TARGET" ]; then
    # The release that was live before this one, as deploy.sh recorded it;
    # folder dates are not reliable (an adopted pre-release build is newer
    # on disk than the release deployed just before it).
    TARGET=$(sed -n 's/^previous=//p' "$RELEASES/$CURRENT/RELEASE" 2>/dev/null || true)
    [ -n "$TARGET" ] && [ -d "$RELEASES/$TARGET/dist" ] && [ "$TARGET" != "$CURRENT" ] || TARGET=""
fi
if [ -z "$TARGET" ]; then
    TARGET=$(ls -1t "$RELEASES" | grep -E '^[0-9a-f]{40}$' | grep -vx "$CURRENT" | head -1 || true)
fi
# Accept a short sha.
TARGET=$(ls -1 "$RELEASES" | grep -E "^${TARGET}[0-9a-f]*$" | head -1 || true)
[ -n "$TARGET" ] && [ -d "$RELEASES/$TARGET/dist" ] || { echo "No such release. ./rollback.sh --list" >&2; exit 1; }
[ "$TARGET" != "$CURRENT" ] || { echo "$TARGET is already live."; exit 0; }

swap_in() {  # copy a release into backend/dist by rename, never half-copied
    rm -rf backend/dist.next backend/dist.old
    cp -a "$RELEASES/$1/dist" backend/dist.next
    mv backend/dist backend/dist.old && mv backend/dist.next backend/dist
    rm -rf backend/dist.old
}
echo "Rolling back: $CURRENT -> $TARGET"
git fetch -q origin || true
git checkout -q --detach "$TARGET"
if [ "$(git rev-parse "$TARGET":package-lock.json)" != "$(git rev-parse "$CURRENT":package-lock.json 2>/dev/null || echo none)" ]; then
    echo "Lockfile differs -- reinstalling production dependencies..."
    npm ci --omit=dev --workspace backend
fi
(cd backend && npx --no-install prisma generate >/dev/null)

swap_in "$TARGET"
pm2 reload ecosystem.config.js --env production --update-env
if curl --retry 10 --retry-delay 2 --retry-connrefused -fsS http://localhost:3001/api/v1/health/ready >/dev/null; then
    echo "$TARGET" > "$RELEASES/CURRENT"
    pm2 save >/dev/null
    echo "Now on $TARGET. Healthy."
else
    echo "Health check FAILED on $TARGET -- restoring $CURRENT" >&2
    git checkout -q --detach "$CURRENT"
    (cd backend && npx --no-install prisma generate >/dev/null)
    swap_in "$CURRENT"
    pm2 reload ecosystem.config.js --env production --update-env
    exit 1
fi

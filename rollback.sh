#!/bin/bash
# Roll the backend back (or forward) to a kept release (owner rule
# 2026-12-13: every change must be reversible). Run on the EC2 host as
# ubuntu, or over SSM:
#
#   /home/ubuntu/releases/rollback.sh            # to the release before the live one
#   /home/ubuntu/releases/rollback.sh <sha>      # to a named release (7-40 hex chars)
#   /home/ubuntu/releases/rollback.sh --list
#
# Use the copy in /home/ubuntu/releases/: it survives rolling back to a
# commit that has no rollback.sh (the 2026-12-13 drill hit exactly that).
# deploy.sh refreshes it on every deploy.
#
# What it does: checks the repository out at that commit (so git, the
# lockfile, the Prisma schema and the running build agree), reinstalls
# dependencies only if they differ from what is installed, regenerates the
# Prisma client, copies that release into backend/dist and reloads pm2. If
# anything fails -- the install, the health check -- it puts the previous
# release back the same way, dependencies included.
#
# What it does NOT do: touch the database. Migrations are expand-only
# (docs/ops/ROLLBACK.md), so an older build runs against a newer schema.
set -Eeuo pipefail

# `git checkout` below rewrites the checkout's rollback.sh, and bash reads a
# script by byte offset as it runs (see deploy.sh's DEPLOY_REEXEC note). Run
# from a private copy, removed on exit.
if [ -z "${ROLLBACK_COPY:-}" ]; then
    copy=$(mktemp /tmp/rollback.XXXXXX.sh); cp "$0" "$copy"
    exec env ROLLBACK_COPY="$copy" ROLLBACK_NAME="$0" bash "$copy" "$@"
fi
trap 'rm -f "$ROLLBACK_COPY"' EXIT

APP=/home/ubuntu/apps/hotel-crm
RELEASES="${RELEASES:-/home/ubuntu/releases}"
DEPS_STAMP="$RELEASES/.deps-installed"
cd "$APP"

list_releases() { ls -1t "$RELEASES" 2>/dev/null | grep -E '^[0-9a-f]{40}$' || true; }
CURRENT=$(cat "$RELEASES/CURRENT" 2>/dev/null || true)

if [ "${1:-}" = "--list" ]; then
    for d in $(list_releases); do
        mark=" "; [ "$d" = "$CURRENT" ] && mark="*"
        echo "$mark $d  $(git log -1 --format='%cs %s' "$d" 2>/dev/null | cut -c1-70)"
    done
    exit 0
fi

# One deploy/rollback/env edit at a time. deploy.sh calls this script while
# holding the lock itself and says so with DEPLOY_LOCK_HELD.
if [ -z "${DEPLOY_LOCK_HELD:-}" ]; then
    exec 9>/home/ubuntu/.deploy.lock
    flock -w 60 9 || { echo "Another deploy/rollback/env edit is running." >&2; exit 1; }
fi

[ -n "$CURRENT" ] || { echo "No live release recorded ($RELEASES/CURRENT). Deploy first." >&2; exit 1; }

# --- choose the target ------------------------------------------------------
WANT="${1:-}"
if [ -z "$WANT" ]; then
    # The release that was live before this one, as deploy.sh recorded it.
    WANT=$(sed -n 's/^previous=//p' "$RELEASES/$CURRENT/RELEASE" 2>/dev/null || true)
    if [ -z "$WANT" ] || [ ! -d "$RELEASES/$WANT/dist" ] || [ "$WANT" = "$CURRENT" ]; then
        WANT=$(list_releases | grep -vx "$CURRENT" | head -1)
    fi
    [ -n "$WANT" ] || { echo "No earlier release kept." >&2; exit 1; }
fi
[[ "$WANT" =~ ^[0-9a-f]{7,40}$ ]] || { echo "Not a commit sha: $WANT" >&2; exit 1; }
MATCHES=$(list_releases | awk -v w="$WANT" 'index($0, w) == 1')
[ -n "$MATCHES" ] || { echo "No kept release matches $WANT. ${ROLLBACK_NAME:-rollback.sh} --list" >&2; exit 1; }
[ "$(echo "$MATCHES" | wc -l)" -eq 1 ] || { echo "$WANT matches several releases; give more of the sha." >&2; exit 1; }
TARGET="$MATCHES"
[ "$TARGET" != "$CURRENT" ] || { echo "$TARGET is already live."; exit 0; }

# --- helpers ----------------------------------------------------------------
deps_id() { echo "$(git rev-parse "$1":package-lock.json)-$(git rev-parse "$1":backend/package.json)"; }

ensure_deps() {  # make node_modules match commit $1 (production deps, backend only)
    local want; want=$(deps_id "$1")
    if [ "$(cat "$DEPS_STAMP" 2>/dev/null)" != "$want" ]; then
        echo "Installing production dependencies for ${1:0:12}..."
        rm -f "$DEPS_STAMP"   # unknown until the install completes
        # Explicit: in restore() errexit is off, and a failed install must
        # never be stamped as installed.
        npm ci --omit=dev --workspace backend || return 1
        echo "$want" > "$DEPS_STAMP"
    fi
}

swap_in() {  # copy a release into backend/dist by rename, never half-copied
    rm -rf backend/dist.next backend/dist.old
    cp -a "$RELEASES/$1/dist" backend/dist.next
    [ -e backend/dist ] && mv backend/dist backend/dist.old
    mv backend/dist.next backend/dist
    rm -rf backend/dist.old
}

activate() {  # git + deps + prisma client + build for release $1, then reload
    git checkout -q -f --detach "$1"
    ensure_deps "$1"
    (cd backend && npx --no-install prisma generate >/dev/null)
    swap_in "$1"
    pm2 reload ecosystem.config.js --env production --update-env >/dev/null
}

healthy() { curl --retry 15 --retry-delay 2 --retry-connrefused -fsS http://localhost:3001/api/v1/health/ready >/dev/null; }

restore() {
    trap - ERR
    echo "Rollback to ${TARGET:0:12} FAILED -- restoring ${CURRENT:0:12}" >&2
    set +e
    git checkout -q -f --detach "$CURRENT"
    ensure_deps "$CURRENT" || echo "WARNING: reinstalling dependencies for ${CURRENT:0:12} FAILED; node_modules may be incomplete. Fix before the next restart." >&2
    (cd backend && npx --no-install prisma generate >/dev/null)
    swap_in "$CURRENT"
    pm2 reload ecosystem.config.js --env production --update-env >/dev/null
    if healthy; then echo "Restored ${CURRENT:0:12}; it answers health checks." >&2
    else echo "Restored ${CURRENT:0:12} but it is NOT healthy. See docs/ops/ROLLBACK.md." >&2; fi
    exit 1
}

# --- go ---------------------------------------------------------------------
echo "Switching: ${CURRENT:0:12} -> ${TARGET:0:12}"
git fetch -q origin || true
trap restore ERR
activate "$TARGET"
healthy || restore
trap - ERR
echo "$TARGET" > "$RELEASES/CURRENT"
pm2 save >/dev/null
echo "Now on $TARGET. Healthy."

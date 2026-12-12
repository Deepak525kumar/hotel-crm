#!/bin/bash
# Back up the production backend/.env before changing it (owner rule
# 2026-12-13). That file is an untracked, hand-edited copy that exists only
# on the EC2 host: a bad edit had no previous version anywhere.
#
#   ./env-edit.sh set KEY VALUE     # backup, then set (or add) KEY
#   ./env-edit.sh unset KEY         # backup, then remove KEY
#   ./env-edit.sh backup            # backup only (before a manual edit)
#   ./env-edit.sh list              # backups, newest first
#   ./env-edit.sh restore [FILE]    # put a backup back (default: newest)
#
# Changes take effect on `pm2 reload ecosystem.config.js --env production
# --update-env`; this script does not restart anything. The last 10 backups
# are kept, mode 600 (they hold secrets).
set -euo pipefail
ENV=/home/ubuntu/apps/hotel-crm/backend/.env
DIR=/home/ubuntu/env-backups
mkdir -p "$DIR" && chmod 700 "$DIR"

backup() {
    local f; f="$DIR/env.$(date -u +%Y%m%dT%H%M%SZ)"
    cp -p "$ENV" "$f" && chmod 600 "$f"
    ls -1t "$DIR"/env.* | tail -n +11 | xargs -r rm -f
    echo "Backed up to $f"
}

case "${1:-}" in
    backup) backup ;;
    list) ls -1t "$DIR"/env.* ;;
    set)
        [ $# -eq 3 ] || { echo "usage: $0 set KEY VALUE" >&2; exit 1; }
        backup
        tmp=$(mktemp); grep -v "^$2=" "$ENV" > "$tmp" || true
        printf '%s=%s\n' "$2" "$3" >> "$tmp"
        cat "$tmp" > "$ENV" && rm -f "$tmp"; echo "Set $2" ;;
    unset)
        [ $# -eq 2 ] || { echo "usage: $0 unset KEY" >&2; exit 1; }
        backup
        tmp=$(mktemp); grep -v "^$2=" "$ENV" > "$tmp" || true
        cat "$tmp" > "$ENV" && rm -f "$tmp"; echo "Removed $2" ;;
    restore)
        src="${2:-$(ls -1t "$DIR"/env.* | head -1)}"
        backup
        cat "$src" > "$ENV"; echo "Restored $src (the replaced file was backed up first)" ;;
    *) sed -n '2,15p' "$0"; exit 1 ;;
esac

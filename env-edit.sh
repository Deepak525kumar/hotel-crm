#!/bin/bash
# Back up the production backend/.env before changing it (owner rule
# 2026-12-13). That file is an untracked, hand-edited copy that exists only
# on the EC2 host: a bad edit had no previous version anywhere.
#
#   ./env-edit.sh set KEY            # value read from stdin (hidden prompt if a terminal)
#   ./env-edit.sh unset KEY
#   ./env-edit.sh backup             # backup only (before a manual edit)
#   ./env-edit.sh list               # backups, newest first
#   ./env-edit.sh restore [FILE]     # put a backup back (default: newest)
#
# SECRETS: the value is never a command-line argument. An argument sent with
# `aws ssm send-command` is stored in SSM command history (readable by anyone
# with ssm:List*/Get*), may reach CloudTrail, and shows in `ps` (security
# review 2026-12-13, M2). For a secret, open an interactive Session Manager
# shell (`aws ssm start-session`) and type it at the hidden prompt. Over
# send-command use this only for non-secret values, piped in.
#
# Takes effect on `pm2 reload ecosystem.config.js --env production
# --update-env`; this script restarts nothing. Keeps the last 20 backups,
# mode 600, in a mode-700 directory owned by ubuntu.
set -euo pipefail
ENV=/home/ubuntu/apps/hotel-crm/backend/.env
DIR=/home/ubuntu/env-backups
KEEP=20

# As ubuntu only: run as root, the backup directory and the rewritten .env
# would become root-owned and break the next ubuntu run and the app itself.
[ "$(id -un)" = ubuntu ] || { echo "Run as ubuntu (sudo -u ubuntu $0 ...)" >&2; exit 1; }

# One writer at a time, shared with deploy.sh and rollback.sh.
exec 9>/home/ubuntu/.deploy.lock
flock -w 60 9 || { echo "Another deploy/rollback/env edit is running." >&2; exit 1; }

mkdir -p "$DIR" && chmod 700 "$DIR"

valid_key() { [[ "$1" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || { echo "Invalid key: $1" >&2; exit 1; }; }

backup() {
    local f; f=$(mktemp "$DIR/env.$(date -u +%Y%m%dT%H%M%SZ).XXXX")
    cp -p "$ENV" "$f" && chmod 600 "$f"
    # shellcheck disable=SC2012
    ls -1t "$DIR"/env.* | tail -n +$((KEEP + 1)) | xargs -r rm -f
    echo "Backed up to $f"
}

# Write via a temp file in the same directory and rename: a full disk or a
# kill mid-write can no longer leave .env empty (correctness review #24).
replace_env() {  # stdin -> .env, atomically, keeping mode 600
    local tmp; tmp=$(mktemp "$(dirname "$ENV")/.env.new.XXXX")
    cat > "$tmp"
    chmod 600 "$tmp"
    mv -f "$tmp" "$ENV"
}

without_key() { awk -F= -v k="$1" '$1 != k' "$ENV"; }  # exact key, never a regex

case "${1:-}" in
    backup) backup ;;
    list) ls -1t "$DIR"/env.* ;;
    set)
        [ $# -eq 2 ] || { echo "usage: $0 set KEY   (value on stdin)" >&2; exit 1; }
        valid_key "$2"
        if [ -t 0 ]; then read -r -s -p "Value for $2: " value; echo; else IFS= read -r value || true; fi
        [ -n "$value" ] || { echo "Empty value refused (use unset)." >&2; exit 1; }
        case "$value" in *$'\n'*|*$'\r'*) echo "Value contains a line break; refused." >&2; exit 1 ;; esac
        backup
        { without_key "$2"; printf '%s=%s\n' "$2" "$value"; } | replace_env
        echo "Set $2" ;;
    unset)
        [ $# -eq 2 ] || { echo "usage: $0 unset KEY" >&2; exit 1; }
        valid_key "$2"
        backup
        without_key "$2" | replace_env
        echo "Removed $2" ;;
    restore)
        src="${2:-$(ls -1t "$DIR"/env.* 2>/dev/null | head -1)}"
        case "$src" in "$DIR"/env.*) ;; *) echo "Restore only from $DIR/env.*" >&2; exit 1 ;; esac
        [ -s "$src" ] || { echo "No such backup (or empty): $src" >&2; exit 1; }
        backup
        replace_env < "$src"
        echo "Restored $src (the replaced file was backed up first)" ;;
    *) sed -n '2,20p' "$0"; exit 1 ;;
esac

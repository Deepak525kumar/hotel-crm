# 2026-12-13 — Hardening of steps 0 (rollback) and 1 (room board backend)

Owner instruction: harden each step before building on it. Two independent
reviews (security; correctness/robustness) of commits `acc8fc84`..`3b8ef4c0`.
Every finding below was fixed or is listed as deliberately deferred.

## Room board (`backend/src/modules/housekeeping/service.ts`)

| Finding | Fix | Pinned by |
|---|---|---|
| Worker DND released colleagues' claims and hid finished rooms (security M1) | worker DND only on an unclaimed UNCLEAN room, and back | db test "DND…" |
| Room set back to UNCLEAN could never be started again; re-clean impossible (unique RoomLog per day) | UNCLEAN clears claim + finish time; Finish reuses the day's log | "re-clean…" |
| Finish not atomic; retry stuck on "already logged by you"; fake success after manager override | retry links own existing log; 409 when the room changed; audit row | "retried Finish…", "manager override…" |
| Night shift across midnight stranded rooms | shift's day for Start; Cancel/Finish find own claim on any day | "night shift…" |
| Bulk import/occupancy: thousands of queries in one 5 s transaction | set-based (createMany / grouped updateMany), 30 s headroom | "1500-room hotel…" (0.6 s) |
| Old-flow typed logs invisible to the board; second cleaner could start a logged room | board merges typed logs (`from_typed_log`); Start refuses | "typed in the old flow…" |
| Checked-out / yesterday's shift counted as on site | only IN_PROGRESS shifts, today or (night) yesterday | "checked out…" |
| No row shown as CLEAN | `null` + `not_set` count | "nobody has said anything…" |
| Re-saving occupancy overwrote manual statuses; no revert of a mistaken departure | only `status_changed_by_id IS NULL` rows change; revert added | "re-saving occupancy…" |
| Upsert races → 500 | createMany skipDuplicates; setStatus retries once on P2002; import race → 409 | — |
| State + event not atomic | one transaction each | "every status change left an event" |
| Invalid dates (2026-13-45) → 500; unbounded days | real-date check; occupancy −7..+60 days; on-site roles only their shift's day | "days far away…" |
| No service tests (only static gates) | `housekeeping-board.db.test.ts`, 18 cases on real Postgres, runs in CI | — |

## Ops scripts

| Finding | Fix |
|---|---|
| Secrets passed as arguments land in SSM history (security M2a) | `env-edit.sh set KEY` reads stdin / hidden prompt; runbook: secrets via `start-session` only |
| Key treated as regex (`unset '.*'` wiped the file); newline injection; non-atomic write; restore of a missing file emptied `.env`; root-owned backups | key validated, exact match (awk), line breaks refused, temp+rename (mode 600), restore only from the backup dir, ubuntu only |
| Retried deploy skipped `npm ci` | stamp of what is INSTALLED, written only after success |
| No health check on deploy | health gate; unhealthy build rolls back automatically to the live release |
| No lock | `flock` on `/home/ubuntu/.deploy.lock` in all three scripts |
| Failed rollback left mixed state; restore ignored deps | ERR trap restores git, deps, Prisma client and build; a failed reinstall is reported and never stamped |
| Retention could delete the rollback target | previous release always kept |
| Redeploying the live sha deleted it first | build into `<sha>.new`, rename |
| Short sha as regex / ambiguous match | validated hex, unique prefix required |
| `.deploy.env` sourced (code execution) | parsed with sed; a missing file no longer kills the deploy (found by the simulation) |
| No disk check | refuses below 1 GB free |
| Runbook helper broke on quotes; psql had no env; no failed-migration procedure | base64 `run()`; `.env` sourced for psql; "A migration failed" section |
| Migration guard missed `DECIMAL(10,2) NOT NULL`, unique indexes / FKs on existing tables | paren-aware split; both checks added (16 tests) |

Simulation (Ubuntu 24.04 container, real git, user `ubuntu`, stubbed
npm/npx/pm2/aws/curl): adopt, deps once / skip / reinstall on lockfile
change, **unhealthy deploy rolls itself back**, lock blocks a second writer,
sha validation, default rollback + forward, env-edit key/regex/newline/
restore/permissions, retention keeps 5 and the previous one, install failing
mid-rollback restores the live release with a warning and no false stamp.

Gates: backend tsc clean, lint 0 errors, 5053 tests.

## Deliberately not changed

- `HotelRoom.floor_id`/`hotel_id` consistency is enforced in the service, not by a composite FK (all writes go through it).
- `/features` has no rate limit: constant response, no data.
- Checker board visibility relies on checkers holding WorkerAssignment rows, which they do (`assertCanInspect` requires it).

# ADR-076: Room board and daily room state

## Status

`PROPOSED` — **awaiting human ratification.** Date: 2026-12-13.

The decisions below were taken by the project owner on 2026-12-13 while
approving `docs/implementation/ROOM_BOARD_PLAN.md`. Flipping this record to
`ACCEPTED` is reserved human authority and is not done by the implementing
session.

Supersedes: the "no room-task layer" clause of `ADR-028`. Everything else in
`ADR-028` (manager-entered `RoomsCompletedEntry` counts) stands. Depends on
`ADR-069`/`ADR-072` (rework as a linked assignment), unchanged.

## Context

`ADR-028` deliberately kept rooms as counts and, since 2026-09-01, as rows a
worker types (`RoomLog`). There is no list of a hotel's rooms, no cleaning
status and no occupancy, so nobody can see which rooms still need a clean,
the checker picks from what workers happened to type, and a manager cannot
say "these rooms are departures today".

The product owner wants a simpler, room-centric flow: a board of the hotel's
rooms by floor, each with today's occupancy and cleaning status; cleaners
start and finish a room on the board; checkers check what is waiting.

## Decision

1. **A room inventory per hotel** (`HotelFloor`, `HotelRoom`), set up by the
   manager (bulk paste, or seeded from room numbers already logged).
   `HotelRoom.room_key` uses `RoomLog`'s exact normalisation (trim +
   upper-case), so a board room and a logged room are the same room.
   Rooms are deactivated, never deleted.
2. **Daily room state** (`RoomDay`, one row per room per Berlin calendar
   day, created lazily): occupancy (set by the manager, in the app or through
   Orla) and cleaning status. Every status change writes a `RoomStatusEvent`.
3. **The new flow writes into the existing records.** Finishing a room calls
   the existing `RoomService.logRoom`, so `RoomLog` stays the single record of
   "who cleaned what" for analytics, reports, the leaderboard, rework and
   Orla. Inspections keep writing `QualityVerification`. No consumer of those
   tables changes.
4. **Cleaners pick their own rooms.** Start claims a room; a second Start is
   refused with the holder's name. There is no manager room assignment.
5. **Only workers start and finish rooms**, as only workers log rooms today
   (`rooms:write`, 2026-09-01). Managers set occupancy and may set any status;
   workers may mark DND; CLEAN comes only from an inspection (or from the
   hotel's no-inspection setting).
6. **No new permission tokens.** Reads use `rooms:read` (all five roles,
   scoped in the service exactly like the room picker); manager writes are
   role-gated (`admin`, `manager`, `regional_manager`) plus `rooms:write`.
7. **Kill switch.** `FEATURE_ROOM_BOARD`, exposed on `GET /api/v1/features`,
   decides whether the apps show the board or the previous screens. The
   backend endpoints that older app binaries call stay until adoption.
8. **Score from checkboxes** (owner decision): the checker ticks the items
   that are fine; score = round(100 × ticked ÷ shown); no manual score.
   At least one photo per check, as today. Implemented with the checker app.

## Consequences

- Four additive tables and two enums; nothing existing is altered
  (expand-only, `migration-reversibility.test.ts`). Rolling the code back
  leaves them unused.
- Orla gains `housekeeping.*` tools and loses `rooms.fix_my_room`,
  `rooms.record_worker_count` and `rooms.my_rooms` at the cutover; each tool
  is its own approval under `ADR-053` item 4.
- Not adopted: an Issues/maintenance entity, pay deductions, per-hotel
  rollout (one cutover for everyone).

## Addendum — rules settled in the hardening review (2026-12-13)

Found by an independent security and correctness review of the first
version; each is pinned by `backend/src/__tests__/housekeeping-board.db.test.ts`
against a real database.

- **A cleaner works on their shift's day**, the day `RoomLog` already uses.
  Start takes the live shift's day; Cancel and Finish find the caller's own
  claim on whatever day it was made. (Recomputing "today" stranded night
  shifts across midnight.) Only an IN_PROGRESS shift counts as on site.
- **No row means unknown.** The board returns `occupancy` and
  `cleaning_status` as `null` for a room nobody has said anything about that
  day, and counts them as `not_set`. Clients must not show that as clean.
- **Re-clean on the same day keeps the day's RoomLog.** A manager setting a
  room back to UNCLEAN clears the claim and finish time; the next Finish
  reuses the linked log (one log per room per day stays the rule). The
  inspection "send back" in step 5 uses rework (ADR-069), as today.
- **Old-flow typed logs count.** A RoomLog with no board link shows as
  cleaned (`from_typed_log: true`) and blocks Start, until old binaries are
  gone.
- **Occupancy only changes statuses nobody set by hand**
  (`status_changed_by_id IS NULL`): it never overwrites a manual or flow
  status, and correcting a mistaken departure reverts the UNCLEAN it caused.
- **Workers may only mark "do not disturb" an unclaimed UNCLEAN room**, and
  take it back. They cannot touch a colleague's claim or a room awaiting
  inspection.
- State change and its `RoomStatusEvent` are written in one transaction;
  bulk writes are set-based (1500 rooms in well under a second locally).

# Room board cutover runbook (ROOM_BOARD_PLAN step 6)

The cutover is **one switch**: `FEATURE_ROOM_BOARD` in the EC2 `backend/.env`.

**Switch on:**
- The worker and checker apps (new binaries) show the room board instead of the typed screens.
- Orla retires `rooms.my_rooms`, `rooms.fix_my_room` and `rooms.record_worker_count`. They are hidden from every manifest and refused by the executor, so an older app's chip cannot reach them either (`retiredByRoomBoard` in `chatbot/tools/registry.ts`).
- The board tools (`housekeeping.*`) and `rooms.log_cleaned` remain. `log_cleaned` points a room started on the board to the confirmed finish.

**Switch off:** everything above reverses on the next pm2 reload. That is the rollback.

The old typed endpoints stay answering for older installed binaries (there is no OTA). Remove them only once store adoption of the new version is near complete. That is a separate, later change.

## Before the date: owner and manager actions (none of this is code)

1. **Every active hotel has a room list.**
   - Web → Housekeeping → Setup shows "N of M hotels ready" (`GET /housekeeping/setup/readiness`). Do not switch until N = M.
   - Seed from logged history where it helps, then correct by hand.
2. **New binaries are live in the stores:** worker-app and checker-app built from `main` at or after the step 5 commit, plus manager-app for the daily prompt and summary. Check the store version numbers. A device on an old binary keeps the typed flow, which still works.
3. **Managers know the daily routine:** save occupancy each morning, in the app or via Orla's daily prompt. Without occupancy no room needs cleaning, so the board is empty.
4. **App Store listing still describes Orla.** No new AI feature is added by the cutover, but re-read the listing (CLAUDE.md, guideline 2.3.1).

## On the date

```bash
# SSM to i-00a27148d4660cb45, as ubuntu, in /home/ubuntu/apps/hotel-crm
printf "%s\n" true | ./env-edit.sh set FEATURE_ROOM_BOARD
pm2 reload ecosystem.config.js --env production --update-env
curl -s https://api.deepcleaninghub.de/api/v1/features        # {"room_board":true}
curl -s -o /dev/null -w "%{http_code}\n" https://api.deepcleaninghub.de/api/v1/chatbot/commands   # 401 = Orla booted
```

Then run E2E scenario 29 (`docs/10-testing/e2e/scenarios/29-room-board-cutover.md`) against production with the fictional test hotel, and append a run log.

## Rollback

```bash
printf "%s\n" false | ./env-edit.sh set FEATURE_ROOM_BOARD   # or: ./env-edit.sh restore
pm2 reload ecosystem.config.js --env production --update-env
```

- Board data (rooms, room days, events) stays; it is additive and harmless with the switch off.
- Room logs written through the board are ordinary RoomLogs, so analytics, reports and the leaderboard are unaffected either way.

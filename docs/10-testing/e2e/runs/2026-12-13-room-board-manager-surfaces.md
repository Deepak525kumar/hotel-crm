# 2026-12-13 — Room board step 2: manager web page and manager-app screen

Plan: `docs/implementation/ROOM_BOARD_PLAN.md`, step 2. ADR-076 accepted by the owner the same day.

## What shipped
- Web `/housekeeping` (admin, manager, regional_manager; sidebar "Room board"):
  - Room setup: paste a room list (with ranges and spreadsheet rows) or seed it from logged history, then preview, import, and deactivate or reactivate rooms.
  - Daily board: set occupancy per room or per floor, copy it from the previous day, and change a room's status as a manager.
- manager-app `housekeeping` screen under More: day occupancy per room or per floor, and room-list paste when a hotel has none. The parser is a copy of the web one, pinned byte-identical by `room-list.test.ts`.
- Locale keys `housekeeping.*` and `nav.housekeeping` in all 4 catalogues × 6 languages.

## Gates
- frontend: tsc clean; lint 0 errors; jest 283/283; next build OK.
- manager-app: typecheck clean; lint 0 errors; jest 255/255.
- worker and checker: typecheck clean; lint 0 errors; jest 424 and 395 pass (locale lockstep).
- backend: unchanged.

## Production
- `deepcleaninghub.de/housekeeping` → 200 after the Vercel deploy of 6e8a357a. `/api/v1/features` → `{"room_board":false}` (the worker and checker flows are not switched on).

## Knowingly untested here
- **No browser check at 375px, and no signed-in manager walking through the page on production.** No manager session was available to this run. Needed in the step-2 hardening pass.
- **Writing occupancy through the UI has not been verified at the data layer.** The same endpoints are covered by `housekeeping-board.db.test.ts` against real Postgres; the UI wiring is covered only by types and the build.
- **No room lists entered for real hotels yet.** That is owner and manager data entry, and it must happen before cutover.

## Rollback
- Web: in Vercel, promote the previous deployment.
- manager-app: the screen reaches users only in the next binary.
- Nothing server-side changed.

# 2026-12-09: hotel moved to another group strands its staff

**Scope:** scenario 06 §G, the hotel moved to another Hotel Group.
**Build:** branch `fix/hotel-group-move-strands-staff`, off `main` 67587440.

## What happened in production (2026-12-08)

1. **19:56.** An admin created a new group and moved a hotel into it, alongside two other hotels.
2. **19:58.** The old group was archived.
3. **Result.** All ten employment records stayed on the archived group: 5 workers, 3 checkers, the hotel manager and the regional manager.
4. **Effect.** The rest of the evening, every group-scoped read found nobody at that hotel. That covers `listEligibleWorkerIds`, roster scope and the assistant's name resolution. The assistant answered "not found" for each person the admin tried to place, and then claimed a placement it never made. That claim is a separate defect, tracked in the Orla work.

## Repair (2026-12-09, production)

- **The ten people.** Re-assigned to the new group through `employeeManagementService.assign()`, the service behind `POST /employees/:id/assign`, with an admin actor. The manager was re-attached to the hotel by the same call (`primary_hotel_id`). The regional manager became the new group's RM. The service wrote one audit row per person.
- **A side effect of the run.** The post-commit `domain_event` log line failed in the one-off script (`Environment not loaded`), so each call reported an error. Nothing was lost: that step is a logger call only. The database was read before anything was retried.
- **The stray job request.** The one the assistant created by mistake was cancelled through `jobRequestService.update()`.
- **Read back from the database:**
  - 0 records left on the archived group;
  - 8 placeable people in the new group;
  - `manager_user_id` set on the hotel;
  - `regional_manager_user_id` set on the new group.

## Fix verified

**Unit:** `hotel.test.ts` and `hotel-group.test.ts`, with 4 new cases.

**Real database:** local Postgres, migrations applied, real `CrmService`. The fixtures were inserted directly; the paths under test were not bypassed.

| Check | Result |
|---|---|
| Before the move, worker and checker found at the hotel | PASS |
| After `updateHotel` to group B, both still found; worker at sibling hotel not found there | PASS |
| Sibling-hotel worker stays in group A | PASS |
| Audit row carries `moved_staff: 2` | PASS |
| One record pointed back at A, then `deleteHotelGroup(A)` → `ConflictError`, nothing archived | PASS |
| With nobody stranded, delete succeeds (A archived with its own sibling hotel) | PASS |
| Moving a hotel into archived A → `ValidationError` | PASS |

**Backend gates:** `tsc`, lint (0 errors), jest 4803/4803.

## Not tested

- The web form flow by hand. The page already shows the API's own 409 message through `useAsyncAction`.
- A hotel moved while one of its staff has an in-flight optimistic-concurrency write to their record. The move bumps `version`, so that write fails with the existing "modified by another process" conflict instead of overwriting.

# ADR-077: Hotel managers see and act on their whole hotel group

## Status

`ACCEPTED` by the project owner on 2026-12-20 (Plan 2 owner decision **D6**:
"Managers stay group-wide (sibling hotels): record as an ADR, no code
change"). It records an existing rule. Nothing in the code changes.

Related: `ADR-022` (employment records are group-grain), `ADR-030`
(manager write authority, capability model; RM holds a manager's full
capability set at group scope, D-5), `ADR-060` (the org chart is flat and
hotel-scoped).

## Context

The 2026-12-20 full traversal (`docs/10-testing/e2e/runs/2026-12-20-full-traversal/`)
raised **WM-11 / SR-10** as a possible security defect, rated high: `mgr12`
manages one hotel (Demo Alsterhof) but sees every person in the Demo Nord
group. That covers the Users list, a user's detail page, and the worker picker on
a new placement. The detail page of a worker at a sibling hotel offers
"Deactivate (temporary pause)" and "Create contract". A manager in Demo Süd
saw only Süd staff, so this is group scope, not a leak across groups. Direct
URLs to a resource in another group were refused.

The code does this on purpose:

- **Employment is group-grain.** `EmploymentRecord.hotel_group_id` is the only
  employer key (`ADR-022`, REQ-EMP-012). A housekeeper is employed by the
  group and works at whichever of its hotels the roster puts them.
- **Scope checks compare groups.** `isWorkerInGroupScope()`
  (`backend/src/lib/scope.ts`) resolves a hotel-scoped manager's hotel to its
  group, then compares that group with the worker's employment group.
  `employee-management`'s `isRecordInScope` does the same.
- **Staffing works across the group.** The worker marketplace is group-wide
  (`roster-scope.ts`). Filling a gap at one hotel with a free worker from a
  sibling hotel is the normal case, and Orla's `fill_with_free_staff` relies
  on it.

The finding asked whether this is the intended rule. Nobody had written the
rule down, so the next audit would raise the same question.

## Decision

1. **A hotel manager's people scope is their hotel's group.** They can read,
   place, and take the employment actions `ADR-030` grants them for any
   worker or checker whose employment record is in that group. This includes
   the pause in employment ("Deactivate (temporary pause)") and contracts.
   The pause in employment is deliberate and was confirmed during the C11 web
   review on 2026-12-20.
2. **A hotel manager's hotel scope stays their own hotel.** Hotel settings,
   the room board, occupancy, and hotel-level analytics stay pinned to
   `scope_hotel_id`. This ADR widens nothing there.
3. **The group boundary is a hard boundary.** Anything outside the group is
   denied, and a direct URL is refused. B2 (checker group scope) and the
   2026-12-20 probes test this.
4. **A regional manager has the same people scope** across their own group
   (`scope_hotel_group_id`), and also has group-wide hotel scope (`ADR-030`
   D-5).

## Consequences

- WM-11 and SR-10 are **by design**, not defects. They move to the history
  table of the E2E suite with a reference to this ADR.
- A future request for "managers see only their own hotel's staff" is a
  product change, not a fix. It would need a new decision, because employment,
  contracts and the marketplace are all keyed by group. Making those
  hotel-grain would undo `ADR-022`.
- Tests: the group-boundary refusals (a manager in another group gets 403)
  already exist in the route and scope DB tests. No new test, because no
  behaviour changed.

## Rollback

There is nothing to roll back in code. To reverse the decision, supersede
this ADR with a new one and carry out the product change described above.

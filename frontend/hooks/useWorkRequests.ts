"use client";

import useSWR from "swr";
import { usePaginatedList } from "@/hooks/usePaginatedList";
import { ApiError, hotelsApi, workRequestsApi } from "@/lib/api";
import type { ListWorkRequestsQuery } from "@/lib/types";

/**
 * Lists work requests for the given filters via SWR.
 *
 * The backend returns pagination metadata in a sibling envelope field that
 * `apiFetch` does not surface, so paging is driven client-side: callers
 * advance `page` and use `hasNext` (a full page was returned) to decide
 * whether a further page exists.
 */
export function useWorkRequests(query: ListWorkRequestsQuery = {}) {
  const perPage = query.per_page ?? 20;
  const { items, hasNext, ...swr } = usePaginatedList(
    // A stable, serialisable key so SWR dedupes/caches per filter combination.
    ["work-requests", { ...query, per_page: perPage }],
    () => workRequestsApi.list({ ...query, per_page: perPage }),
    perPage,
  );
  return { ...swr, requests: items, hasNext };
}

/** Fetches a single work request by id. */
export function useWorkRequest(id: string | null | undefined) {
  return useSWR(
    id ? ["work-request", id] : null,
    ([, requestId]) => workRequestsApi.get(requestId),
  );
}

/**
 * Lists active hotels for the create form's hotel selector. Requests the
 * backend page cap (100) so the selector isn't silently truncated to the
 * default page size.
 */
export function useHotelOptions() {
  const swr = useSWR(["hotel-options"], () =>
    hotelsApi.list({ is_active: "true", limit: 100 }),
  );
  return { ...swr, hotels: swr.data ?? [] };
}

/**
 * Hotel options narrowed to one HotelGroup — the calendar's Regional-Manager
 * hotel picker, and the admin's hotel picker once a group is selected.
 * Server-side filtered (`hotel_group_id`), not a client-side filter over the
 * full list: an admin's platform-wide hotel count is unbounded, and the
 * 100-row cap on the unfiltered list above would silently drop hotels past
 * the first page rather than fail visibly.
 *
 * Passing `null` disables the fetch entirely (SWR null-key), for the admin
 * case where no group is selected yet.
 */
export function useHotelOptionsInGroup(hotelGroupId: string | null | undefined) {
  const swr = useSWR(
    hotelGroupId ? (["hotel-options-in-group", hotelGroupId] as const) : null,
    ([, groupId]) => hotelsApi.list({ is_active: "true", limit: 100, hotel_group_id: groupId }),
  );
  return { ...swr, hotels: swr.data ?? [] };
}

/**
 * Job Dispatch Phase 2 (Epic 9 PRs 9.7-9.9, MIG-GAP-04/05/06): lists
 * broadcasts, i.e. work requests that carry skill_slots. Filters
 * server-side via `is_broadcast: true` (GET /work-requests?is_broadcast=
 * true), so pagination is honest — `hasNext` reflects the actual filtered
 * result set, not a raw unfiltered page that got trimmed client-side
 * afterward (an earlier version of this hook did that, before the
 * server-side filter existed; see git history if the old client-side
 * approach needs revisiting).
 *
 * Gated by FEATURE_JOBDISPATCH_PHASE2 server-side (404 while disabled,
 * surfaced to the caller as a normal fetch error).
 */
export function useBroadcasts(query: ListWorkRequestsQuery = {}) {
  const perPage = query.per_page ?? 20;
  const { items, hasNext, ...swr } = usePaginatedList(
    ["work-requests-broadcasts", { ...query, is_broadcast: true, per_page: perPage }],
    () => workRequestsApi.list({ ...query, is_broadcast: true, per_page: perPage }),
    perPage,
  );
  return { ...swr, broadcasts: items, hasNext };
}

/**
 * Job Dispatch Phase 2 (Epic 9 PRs 9.7-9.9, MIG-GAP-04/05/06): per-skill-slot
 * eligibility for one broadcast. The backend route has no requireRole gate,
 * but its response is role-scoped server-side (no eligible_worker_ids field
 * exists on the wire for anyone). Pass `null` for a viewer this UI simply
 * doesn't show the eligibility section to (a UX/scope choice, not a
 * data-exposure control) — see requests/broadcasts/[id]/page.tsx.
 */
export function useBroadcastEligibility(id: string | null | undefined) {
  return useSWR(
    id ? ["broadcast-eligibility", id] : null,
    ([, requestId]) => workRequestsApi.getBroadcastEligibility(requestId),
  );
}

/**
 * Every open or part-filled job request in the caller's scope, as the
 * dashboard reads them. One query (one SWR cache entry) shared by the
 * "needs me" count, the week look-ahead and the fill-gap links.
 *
 * `available` is false while FEATURE_JOBDISPATCH_PHASE2 is off: the list,
 * raise, close and place-on-calendar routes all sit behind that one flag and
 * 404 together, so a 404 here is the only signal the client has that the
 * fill-gap actions would fail too.
 */
/**
 * Open requests as the server defines them (D9, 2026-12-20): broadcast or
 * not, OPEN or PARTIALLY_FILLED, from today (Berlin), soonest first. The
 * "needs me" count reads this, so it equals the manager app's Home, the
 * Requests list's "Open requests" filter and Analytics -- they had shown 0, 6
 * and 2 for one hotel (MA-9 / RM-A2).
 */
export function useOpenRequests() {
  const perPage = 100;
  const { items, hasNext, ...swr } = usePaginatedList(
    ["work-requests-live", perPage],
    () => workRequestsApi.list({ live: "true", per_page: perPage }),
    perPage,
  );
  return { ...swr, requests: items, hasNext };
}

export function useOpenBroadcasts() {
  const result = useBroadcasts({ status: ["OPEN", "PARTIALLY_FILLED"], per_page: 100 });
  const available = !(result.error instanceof ApiError && result.error.status === 404);
  return { ...result, available };
}

"use client";

import useSWR from "swr";
import { usePaginatedList } from "@/hooks/usePaginatedList";
import { usersApi } from "@/lib/api";
import type { ListUsersQuery, UserSummary } from "@/lib/types";

/**
 * Lists users for the admin directory via SWR. Paging is client-side (the
 * backend's pagination metadata isn't surfaced by `apiFetch`): advance `page`
 * and use `hasNext` (a full page came back) to decide whether more exist.
 */
export function useUsers(query: ListUsersQuery = {}) {
  const limit = query.limit ?? 20;
  const { items, hasNext, ...swr } = usePaginatedList(
    ["users", { ...query, limit }],
    () => usersApi.list({ ...query, limit }),
    limit,
    { refreshInterval: process.env.NODE_ENV === 'test' ? 0 : 5000 }
  );
  return { ...swr, users: items, hasNext };
}

/** Fetches a single user by id (detail endpoint — includes permissions). */
export function useUser(id: string | null | undefined) {
  return useSWR(id ? ["user", id] : null, ([, userId]) => usersApi.get(userId));
}

/** Ten pages of 100: far beyond any one group's staff, and a hard stop on a runaway loop. */
const DIRECTORY_MAX_PAGES = 10;

/**
 * The caller's scoped user list as an id -> user map, for naming the people a
 * row only knows by id (absences, payslip requests, attendance). One paged
 * read of GET /users instead of a GET /users/:id per row; the server already
 * narrows it to the caller's scope and it is the read that carries `phone`.
 * Pass `false` to skip it for a viewer who would get a 403 (no users:read).
 */
export function useUserDirectory(enabled: boolean = true) {
  return useSWR(enabled ? "user-directory" : null, async () => {
    const byId = new Map<string, UserSummary>();
    for (let page = 1; page <= DIRECTORY_MAX_PAGES; page += 1) {
      const batch = await usersApi.list({ page, limit: 100 });
      for (const u of batch) byId.set(u.id, u);
      if (batch.length < 100) break;
    }
    return byId;
  });
}

import { api } from '@hotel-crm/mobile-shared';

/**
 * Everyone who can be put on a shift: workers AND checkers, merged by id.
 *
 * Reported 2026-12-15: "why am I not able to find checker if I am trying to
 * place them in calendar". A checker works a shift exactly as a worker does
 * (2026-08-27), and the backend gate (`isWorkerEligibleForHotel`) is
 * role-agnostic, but the add-placement, reassign and mark-absence sheets
 * all fetched `role: 'worker'` only. The web fixed this in
 * `useShiftWorkerOptions` (frontend/hooks/useHotels.ts); this is the same
 * merge. `GET /users` takes one role, hence two calls.
 */
export async function listShiftStaff() {
  const [workers, checkers] = await Promise.all([
    api.users.list({ role: 'worker', limit: 100 }),
    api.users.list({ role: 'checker', limit: 100 }),
  ]);
  const byId = new Map<string, (typeof workers)[number]>();
  for (const u of [...workers, ...checkers]) byId.set(u.id, u);
  return Array.from(byId.values()).sort((a, b) =>
    `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`)
  );
}

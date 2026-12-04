"use client";

import { useTranslation } from "react-i18next";
import { useHotels } from "@/hooks/useHotels";
import { useAuthStore } from "@/stores/auth";
import { Select } from "@/components/ui";
import type { AuthUser } from "@/lib/types";

/**
 * Whether this user has a hotel choice to make at all. Web twin of
 * `canChooseHotel` in mobile/manager-app/src/lib/hotel-filter.ts, which asks
 * the resolved scope (group/global) rather than the role -- both clients must
 * agree on who sees a picker.
 *
 * - admin: global scope, always chooses.
 * - regional_manager: listed explicitly. Role gates in this codebase are
 *   exact-match strings, and a check written for `manager` alone has silently
 *   dropped RM at ~40 sites with no error anywhere. RM is the role that most
 *   needs this picker (a whole group of hotels).
 * - manager: a hotel manager carries `scope_hotel_id` -- their scope IS one
 *   hotel, so a picker would offer one option and change nothing. Hidden.
 * - worker/checker: never. Those endpoints already self-scope them server-side.
 *
 * Scope fields that are explicitly null on both sides for a non-admin is the
 * mobile `none` scope: the server denies every scoped read, so there is
 * nothing to narrow. Fields that are merely ABSENT (an older cached /auth/me)
 * are treated as "unknown" and fall back to showing the picker -- the list is
 * server-scoped either way, so the worst case is a picker over the hotels the
 * server already lets them see, which is what /analytics showed before this
 * component existed.
 *
 * View convenience only, never a gate: every endpoint this feeds re-derives
 * scope from the token and narrows/403s an out-of-scope hotel_id itself.
 */
export function canChooseHotel(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  if (user.role !== "manager" && user.role !== "regional_manager") return false;
  if (user.scope_hotel_id) return false;
  if (user.scope_hotel_id === null && user.scope_hotel_group_id === null) return false;
  return true;
}

/**
 * Maps the picker's "All hotels" value back to "no filter". `toQuery` happens
 * to drop "" from the URL, but the SWR keys do not: useDashboardStats keys on
 * `hotelId ?? "all"`, and the list hooks key on the whole query object, so ""
 * and undefined would be two cache entries for one request -- the unfiltered
 * view would refetch from cold every time someone toggled back to "All".
 * undefined is the single spelling of "no filter".
 */
export function hotelFilterFor(selected: string | null | undefined): string | undefined {
  return selected ? selected : undefined;
}

export interface HotelFilterProps {
  /** Selected hotel id, or "" for all hotels. */
  value: string;
  onChange: (hotelId: string) => void;
  /**
   * When set, renders without a visible label and uses this as the accessible
   * name. /analytics and /leaderboard place the picker in the page header as
   * an unlabelled "Scope" control, and their tests find it by that name.
   */
  ariaLabel?: string;
  className?: string;
}

function HotelFilterSelect({ value, onChange, ariaLabel, className }: HotelFilterProps) {
  const { t } = useTranslation();
  // GET /crm/hotels is scoped server-side (RM -> their group's hotels, admin
  // -> all), so this never needs client-side narrowing. 100 is the backend's
  // per-page cap; no group in production is near it.
  const { hotels } = useHotels({ is_active: "true", limit: 100 });

  return (
    <div className={className ?? "w-full sm:w-64"}>
      <Select
        label={ariaLabel ? undefined : t("fields.hotel")}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t("filters.allHotels")}</option>
        {hotels.map((h) => (
          <option key={h.id} value={h.id}>
            {h.name}
          </option>
        ))}
      </Select>
    </div>
  );
}

/**
 * The one hotel picker for list/analytics pages. Renders nothing for a user
 * with no choice to make (see {@link canChooseHotel}); split from the select
 * so a hidden picker never fires the /crm/hotels request.
 */
export function HotelFilter(props: HotelFilterProps) {
  const user = useAuthStore((s) => s.user);
  if (!canChooseHotel(user)) return null;
  return <HotelFilterSelect {...props} />;
}

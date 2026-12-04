"use client";

import { useTranslation } from "react-i18next";
import { useAuthStore } from "@/stores/auth";
import { useOpenBroadcasts } from "@/hooks/useWorkRequests";
import { canAct, placeWorkerHref, raiseJobHref } from "@/lib/dashboard";
import { TextLink } from "@/components/ui";

/**
 * "Raise job request" and "Place a worker" for one gap -- a no-show today or
 * an unfilled request this week. Both are LINKS to the existing forms with
 * the gap prefilled, not forks of those forms: the raise form carries the
 * skill-line and target-role rules, and the placement form the eligible-worker
 * picker, and a second copy of either would drift.
 *
 * Raise: POST /work-requests/broadcasts, requireRole(admin, manager,
 * regional_manager) + requirePermission('staffing:write').
 * Place: POST /assignments/calendar-entries, requireRole(admin, manager,
 * regional_manager), no permission token.
 * Both 404 while FEATURE_JOBDISPATCH_PHASE2 is off, so both hide then.
 */
export function FillGapLinks({
  hotelId,
  day,
  start,
  end,
  headcount,
}: {
  hotelId: string;
  day: string;
  start?: string | null;
  end?: string | null;
  headcount?: number;
}) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const { available } = useOpenBroadcasts();
  if (!available) return null;

  const canRaise = canAct(user, "staffing:write");
  const canPlace = canAct(user);
  if (!canRaise && !canPlace) return null;

  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {canRaise && (
        <TextLink
          href={raiseJobHref({
            hotel_id: hotelId,
            shift_date: day,
            shift_start_time: start ?? undefined,
            shift_end_time: end ?? undefined,
            headcount: headcount ? String(headcount) : undefined,
          })}
        >
          {t("requests.raiseBroadcastAction")}
        </TextLink>
      )}
      {canPlace && (
        <TextLink href={placeWorkerHref({ hotel_id: hotelId, day })}>
          {t("requests.placeWorkerAction")}
        </TextLink>
      )}
    </span>
  );
}

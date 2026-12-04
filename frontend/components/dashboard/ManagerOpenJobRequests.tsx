"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useBroadcasts } from "@/hooks/useWorkRequests";
import { ApiError } from "@/lib/api";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { OPEN_JOB_STATUSES, upcomingOpenJobRequests } from "@/lib/dashboard";
import { Card, CardContent, CardHeader, CardTitle, Skeleton, TextLink } from "@/components/ui";
import { useDirectionalArrow } from "@/components/ui/BackLink";

const SHOWN = 5;

/**
 * Band 3: the next unfilled job requests, soonest first. Same query (and so
 * the same SWR cache entry) as the "open job requests" line in
 * ManagerActionRequired.
 */
export function ManagerOpenJobRequests({ today }: { today?: string }) {
  const { t } = useTranslation();
  const forwardArrow = useDirectionalArrow("forward");
  const day = useMemo(() => today ?? todayKeyInCalendarTimezone(), [today]);
  const { broadcasts, isLoading, error } = useBroadcasts({
    status: OPEN_JOB_STATUSES,
    per_page: 100,
  });

  // 404 = FEATURE_JOBDISPATCH_PHASE2 off: there are no job requests to show,
  // which is an empty band, not a broken one.
  const unavailable = error instanceof ApiError && error.status === 404;
  const upcoming = upcomingOpenJobRequests(broadcasts, day).slice(0, SHOWN);

  return (
    <Card className="min-w-0">
      <CardHeader className="flex items-center justify-between gap-2">
        <CardTitle>{t("dashboard.openJobRequests")}</CardTitle>
        <TextLink href="/requests/broadcasts" className="shrink-0 text-sm">
          {t("home.viewAll")} {forwardArrow}
        </TextLink>
      </CardHeader>
      <CardContent>
        {error && !unavailable ? (
          <p role="alert" className="py-4 text-center text-sm text-red-600 dark:text-red-400">
            {t("requests.broadcastsLoadFailed")}
          </p>
        ) : isLoading ? (
          <div className="space-y-2" data-testid="jobs-skeleton">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full dark:bg-gray-800" />
            ))}
          </div>
        ) : upcoming.length === 0 ? (
          <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">
            {t("dashboard.noOpenJobRequests")}
          </p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {upcoming.map((r) => (
              <li key={r.id} className="flex min-w-0 items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <TextLink
                    href={`/requests/broadcasts/${r.id}`}
                    className="block truncate text-sm font-medium"
                    title={r.hotel?.name}
                  >
                    {r.hotel?.name ?? "—"}
                  </TextLink>
                  {/* The raw YYYY-MM-DD, as the broadcasts list shows it:
                      formatDate() would parse it as UTC midnight and show the
                      previous day to anyone west of Greenwich. */}
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {r.shift_date} · {r.shift_start_time}–{r.shift_end_time}
                  </p>
                </div>
                <span className="shrink-0 text-sm tabular-nums text-gray-700 dark:text-gray-300">
                  {t("dashboard.filledOf", { confirmed: r.workers_confirmed, needed: r.workers_needed })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

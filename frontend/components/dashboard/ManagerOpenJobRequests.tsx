"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useOpenBroadcasts } from "@/hooks/useWorkRequests";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { addDaysToKey, groupByShiftDate, upcomingOpenJobRequests } from "@/lib/dashboard";
import { Card, CardContent, CardHeader, CardTitle, Skeleton, TextLink } from "@/components/ui";
import { useDirectionalArrow } from "@/components/ui/BackLink";
import { CloseJobRequestButton } from "./CloseJobRequestButton";
import { FillGapLinks } from "./FillGapLinks";

/** Today and the six days after it: the window a manager can still staff. */
const WINDOW_DAYS = 7;

/** "Fri, 4 Dec" in the reader's language, from a bare Berlin date. */
function dayLabel(key: string, lang: string): string {
  const [y, m, d] = key.split("-").map(Number);
  // A local-midnight Date formatted without a timeZone keeps its own y/m/d,
  // so the label is the day the key names for every viewer.
  return new Date(y!, m! - 1, d!).toLocaleDateString(lang, { weekday: "short", day: "numeric", month: "short" });
}

/**
 * Band 4b: unfilled job requests over the next seven days, grouped by day,
 * each with what can be done about it -- raise another request or place a
 * worker for the gap, or close it if it is no longer needed. Same query (and
 * SWR cache entry) as the "open job requests" line in ManagerActionRequired.
 */
export function ManagerOpenJobRequests({ today }: { today?: string }) {
  const { t, i18n } = useTranslation();
  const forwardArrow = useDirectionalArrow("forward");
  const from = useMemo(() => today ?? todayKeyInCalendarTimezone(), [today]);
  const to = addDaysToKey(from, WINDOW_DAYS - 1);
  const { broadcasts, isLoading, error, available } = useOpenBroadcasts();
  const groups = groupByShiftDate(upcomingOpenJobRequests(broadcasts, from, to));

  return (
    <Card className="min-w-0">
      <CardHeader className="flex items-center justify-between gap-2">
        <CardTitle>{t("dashboard.unfilledThisWeek")}</CardTitle>
        <TextLink href="/requests/broadcasts" className="shrink-0 text-sm">
          {t("home.viewAll")} {forwardArrow}
        </TextLink>
      </CardHeader>
      <CardContent>
        {error && available ? (
          <p role="alert" className="py-4 text-center text-sm text-red-600 dark:text-red-400">
            {t("requests.broadcastsLoadFailed")}
          </p>
        ) : isLoading ? (
          <div className="space-y-2" data-testid="jobs-skeleton">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full dark:bg-gray-800" />
            ))}
          </div>
        ) : groups.length === 0 ? (
          // Also what a 404 (FEATURE_JOBDISPATCH_PHASE2 off) shows: there are
          // no job requests, which is an empty band, not a broken one.
          <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">
            {t("dashboard.noOpenJobRequests")}
          </p>
        ) : (
          <div className="space-y-4">
            {groups.map((g) => (
              <section key={g.day} aria-label={dayLabel(g.day, i18n.language)} className="min-w-0">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  {g.day === from ? t("common.today") : dayLabel(g.day, i18n.language)}
                </h3>
                <ul className="mt-1 divide-y divide-gray-100 dark:divide-gray-800">
                  {g.requests.map((r) => {
                    const hotel = r.hotel?.name ?? "—";
                    const open = Math.max(0, r.workers_needed - r.workers_confirmed);
                    return (
                      <li key={r.id} className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                        <div className="min-w-0">
                          <TextLink
                            href={`/requests/broadcasts/${r.id}`}
                            className="block truncate text-sm font-medium"
                            title={hotel}
                          >
                            {hotel}
                          </TextLink>
                          <p className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                            {r.shift_start_time}–{r.shift_end_time} ·{" "}
                            {t("dashboard.filledOf", { confirmed: r.workers_confirmed, needed: r.workers_needed })}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <FillGapLinks
                            hotelId={r.hotel_id}
                            day={r.shift_date}
                            start={r.shift_start_time}
                            end={r.shift_end_time}
                            headcount={open || undefined}
                          />
                          <CloseJobRequestButton id={r.id} label={`${hotel} · ${r.shift_date} ${r.shift_start_time}`} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

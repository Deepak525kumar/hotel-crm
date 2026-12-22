"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useOpenBroadcasts } from "@/hooks/useWorkRequests";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { buildWeekStrip, weekKeys, weekTotals, type WeekCell } from "@/lib/dashboard";
import { Card, CardContent, CardHeader, CardTitle, Skeleton, TextLink } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useWeekAssignments } from "./useWeekAssignments";
import { intlLocale } from "@/lib/display-dates";

/** A bare Berlin date as a local-midnight Date, so formatting keeps its y/m/d for every viewer. */
function localDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

function Cell({ cell, label }: { cell: WeekCell; label: string }) {
  const { t } = useTranslation();
  return (
    // Opens /calendar in day view on this cell's day (readCalendarDateParam).
    // The hotel is not passed: an admin's hotel filter only applies under a
    // chosen group, so a bare hotel id would be ignored or mislead.
    <TextLink
      href={`/calendar?date=${cell.day}`}
      aria-label={`${label}: ${cell.scheduled}${cell.unfilled ? `, ${t("dashboard.unfilledCount", { count: cell.unfilled })}` : ""}`}
      className={cn(
        "flex min-h-10 flex-col items-center justify-center rounded px-1 py-1 text-sm tabular-nums no-underline",
        cell.unfilled > 0
          ? "bg-amber-100 font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-300"
          : cell.empty
            ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
            : cell.scheduled === 0
              ? "text-gray-400 dark:text-gray-600"
              : "text-gray-900 dark:text-gray-100",
      )}
    >
      <span>{cell.scheduled}</span>
      {cell.unfilled > 0 && (
        <span className="whitespace-nowrap text-[10px] font-medium">
          {t("dashboard.unfilledCount", { count: cell.unfilled })}
        </span>
      )}
    </TextLink>
  );
}

/**
 * Band 4b, "this week at a glance" (owner, 2026-12-04, replacing the unfilled
 * job-request list): shifts scheduled per hotel for today and the next six
 * Berlin days, with thin days marked -- see buildWeekStrip() for what "thin"
 * means and why it is only that.
 *
 * Seven columns cannot fit a phone, so the table scrolls inside its own
 * wrapper; the card carries `min-w-0` so the scroll stays in here and the
 * page itself never grows past the screen (frontend/CLAUDE.md, the admin
 * dashboard lesson).
 */
export function ManagerWeek({ today }: { today?: string }) {
  const { t, i18n } = useTranslation();
  const base = useMemo(() => today ?? todayKeyInCalendarTimezone(), [today]);
  const days = useMemo(() => weekKeys(base), [base]);
  const assignments = useWeekAssignments(base);
  // Failure or 404 (job dispatch off) simply means no unfilled markers; the
  // scheduled counts stand on their own.
  const { broadcasts } = useOpenBroadcasts();

  const rows = useMemo(
    () => buildWeekStrip(assignments.data ?? [], broadcasts, days),
    [assignments.data, broadcasts, days],
  );
  const totals = weekTotals(rows, days);
  const weekday = new Intl.DateTimeFormat(intlLocale(i18n.language), { weekday: "short" });
  const dayNum = new Intl.DateTimeFormat(intlLocale(i18n.language), { day: "numeric", month: "numeric" });
  const fullDay = new Intl.DateTimeFormat(intlLocale(i18n.language), { weekday: "long", day: "numeric", month: "long" });

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{t("dashboard.weekAtAGlance")}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {assignments.error ? (
          <p role="alert" className="px-6 py-8 text-center text-sm text-red-600 dark:text-red-400">
            {t("dashboard.weekLoadFailed")}
          </p>
        ) : assignments.isLoading ? (
          <div className="space-y-2 p-4" data-testid="week-skeleton">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full dark:bg-gray-800" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
            {t("calendar.nothingScheduled")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-800">
                  <th scope="col" className="px-3 py-2 text-start text-xs font-medium text-gray-500 dark:text-gray-400">
                    {t("fields.hotel")}
                  </th>
                  {days.map((d) => {
                    const isToday = d === base;
                    return (
                      <th
                        key={d}
                        scope="col"
                        aria-current={isToday ? "date" : undefined}
                        title={fullDay.format(localDate(d))}
                        className={cn(
                          "px-1 py-2 text-center text-xs font-medium",
                          isToday
                            ? "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
                            : "text-gray-500 dark:text-gray-400",
                        )}
                      >
                        <span className="block">{isToday ? t("common.today") : weekday.format(localDate(d))}</span>
                        <span className="block font-normal tabular-nums">{dayNum.format(localDate(d))}</span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {rows.map((r) => (
                  <tr key={r.hotelId}>
                    <th
                      scope="row"
                      className="max-w-[10rem] truncate px-3 py-1 text-start font-medium text-gray-900 dark:text-gray-100"
                      title={r.hotelName ?? undefined}
                    >
                      {r.hotelName ?? "—"}
                    </th>
                    {r.cells.map((c) => (
                      <td key={c.day} className={cn("p-0.5", c.day === base && "bg-blue-50/50 dark:bg-blue-950/30")}>
                        <Cell cell={c} label={`${r.hotelName ?? "—"}, ${fullDay.format(localDate(c.day))}`} />
                      </td>
                    ))}
                  </tr>
                ))}
                {rows.length > 1 && (
                  <tr className="font-semibold">
                    <th scope="row" className="px-3 py-2 text-start text-gray-900 dark:text-gray-100">
                      {t("common.total")}
                    </th>
                    {totals.map((c) => (
                      <td
                        key={c.day}
                        className={cn(
                          "px-1 py-2 text-center tabular-nums text-gray-900 dark:text-gray-100",
                          c.day === base && "bg-blue-50/50 dark:bg-blue-950/30",
                        )}
                      >
                        {c.scheduled}
                        {c.unfilled > 0 && (
                          <span className="block whitespace-nowrap text-[10px] font-medium text-amber-700 dark:text-amber-400">
                            {t("dashboard.unfilledCount", { count: c.unfilled })}
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

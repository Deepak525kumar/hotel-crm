"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useCalendarEntriesInRange } from "@/hooks/useAssignments";
import { useAttendance } from "@/hooks/useAttendance";
import { useAbsencesInRange } from "@/hooks/useCalendar";
import { useHotels } from "@/hooks/useHotels";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { buildTodayRows, totalTodayRows } from "@/lib/dashboard";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";

/**
 * Band 1, "the day's shape": per hotel, who is scheduled, who is in, who is
 * missing. Mirrors band 1 of the manager app's home
 * (mobile/manager-app/src/app/(app)/index.tsx).
 *
 * The three reads are independent and fail independently, on purpose -- the
 * /calendar page once hid a working panel behind an unrelated read's error
 * (see the comment above ShiftSummaryPanel there):
 *
 * - Attendance is the core of the band; only its failure is a band error.
 * - Calendar placements live behind FEATURE_JOBDISPATCH_PHASE2 and 404 while
 *   it is off. Then the band drops the Scheduled and Not-yet-in columns rather
 *   than erroring: who has checked in is still worth showing.
 * - Absences carry no hotel_id (a worker is off for the day, not off from a
 *   hotel), so they cannot be split per hotel and appear as one count.
 */
export function ManagerToday({ today }: { today?: string }) {
  const { t } = useTranslation();
  // Europe/Berlin, never the browser's or UTC's date: a night-shift manager
  // reading a UTC "today" sees yesterday (lib/calendar.ts).
  const day = useMemo(() => today ?? todayKeyInCalendarTimezone(), [today]);

  const entries = useCalendarEntriesInRange({ from: day, to: day });
  const attendance = useAttendance({ from: day, to: day, per_page: 100 });
  const absences = useAbsencesInRange({ from: day, to: day });
  // Names only, for hotels that appear in attendance but have no placement
  // today (or when placements are unavailable). Attendance rows carry no
  // hotel name. A failure here just leaves the row labelled by "—".
  const { hotels } = useHotels({ page: 1, limit: 100 });

  const scheduleKnown = !entries.error && entries.data !== undefined;
  const rows = useMemo(
    () =>
      buildTodayRows(
        scheduleKnown ? entries.data ?? [] : null,
        attendance.records,
        new Map(hotels.map((h) => [h.id, h.name])),
      ),
    [scheduleKnown, entries.data, attendance.records, hotels],
  );
  const totals = totalTodayRows(rows, scheduleKnown);
  const offToday = absences.data?.length ?? 0;

  const loading = attendance.isLoading || (entries.isLoading && !entries.error);

  return (
    <Card className="min-w-0">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t("dashboard.todayTitle")}</CardTitle>
        {offToday > 0 && (
          <Badge tone="neutral">{t("dashboard.offToday", { count: offToday })}</Badge>
        )}
      </CardHeader>
      <CardContent className="p-0">
        {attendance.error ? (
          <p role="alert" className="px-6 py-8 text-center text-sm text-red-600 dark:text-red-400">
            {t("dashboard.todayLoadFailed")}
          </p>
        ) : loading ? (
          <div className="space-y-2 p-4" data-testid="today-skeleton">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full dark:bg-gray-800" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
            {t("calendar.nothingScheduled")}
          </p>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>{t("fields.hotel")}</TH>
                {scheduleKnown && <TH className="text-end">{t("dashboard.scheduled")}</TH>}
                <TH className="text-end">{t("shifts.checkedIn")}</TH>
                <TH className="text-end">{t("status.absent")}</TH>
                {scheduleKnown && <TH className="text-end">{t("dashboard.notYetIn")}</TH>}
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.hotelId}>
                  <TD className="max-w-[12rem] min-w-0 truncate" title={r.hotelName ?? undefined}>
                    {r.hotelName ?? "—"}
                  </TD>
                  {scheduleKnown && <TD className="text-end tabular-nums">{r.scheduled}</TD>}
                  <TD className="text-end tabular-nums">{r.checkedIn}</TD>
                  <TD className="text-end tabular-nums">{r.absent}</TD>
                  {scheduleKnown && (
                    <TD
                      className={
                        "text-end tabular-nums" +
                        (r.notYetIn ? " font-semibold text-amber-700 dark:text-amber-400" : "")
                      }
                    >
                      {r.notYetIn}
                    </TD>
                  )}
                </TR>
              ))}
              {rows.length > 1 && (
                <TR className="font-semibold">
                  <TD>{t("common.total")}</TD>
                  {scheduleKnown && <TD className="text-end tabular-nums">{totals.scheduled}</TD>}
                  <TD className="text-end tabular-nums">{totals.checkedIn}</TD>
                  <TD className="text-end tabular-nums">{totals.absent}</TD>
                  {scheduleKnown && <TD className="text-end tabular-nums">{totals.notYetIn}</TD>}
                </TR>
              )}
            </TBody>
          </Table>
        )}
        {!attendance.error && !loading && !scheduleKnown && (
          <p className="border-t border-gray-100 px-6 py-2 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
            {t("dashboard.scheduleUnavailable")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

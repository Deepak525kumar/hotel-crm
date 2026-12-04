"use client";

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { addDaysToKey, buildHotelDays } from "@/lib/dashboard";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui";
import { HotelDayList } from "./HotelDayList";
import { useWeekAssignments } from "./useWeekAssignments";

/**
 * Band 4a: tomorrow's roster per hotel, names only. Read-only -- nobody can be
 * checked in, late or absent for a day that has not started, so the rows
 * carry none of today's actions. Tomorrow is today's Berlin date plus one.
 */
export function ManagerTomorrow({ today }: { today?: string }) {
  const { t } = useTranslation();
  const base = useMemo(() => today ?? todayKeyInCalendarTimezone(), [today]);
  const day = addDaysToKey(base, 1);
  const { data, isLoading, error } = useWeekAssignments(base);
  const days = useMemo(() => buildHotelDays((data ?? []).filter((a) => a.day === day), []), [data, day]);

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{t("common.tomorrow")}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {error ? (
          <p role="alert" className="px-6 py-8 text-center text-sm text-red-600 dark:text-red-400">
            {t("dashboard.tomorrowLoadFailed")}
          </p>
        ) : isLoading ? (
          <div className="space-y-2 p-4" data-testid="tomorrow-skeleton">
            {Array.from({ length: 2 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full dark:bg-gray-800" />
            ))}
          </div>
        ) : days.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
            {t("calendar.nothingScheduled")}
          </p>
        ) : (
          <HotelDayList days={days} day={day} live={false} />
        )}
      </CardContent>
    </Card>
  );
}

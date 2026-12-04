"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAttendance } from "@/hooks/useAttendance";
import { useAbsencesInRange } from "@/hooks/useCalendar";
import { useUserDirectory } from "@/hooks/useUsers";
import { useAuthStore } from "@/stores/auth";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { absenceNames, buildHotelDays, canAct, nowHHmmInCalendarTimezone } from "@/lib/dashboard";
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from "@/components/ui";
import { HotelDayList } from "./HotelDayList";
import { useWeekAssignments } from "./useWeekAssignments";

/** Re-evaluated each minute so a shift's start passing turns its row amber without a reload. */
function useBerlinClock(): string {
  const [now, setNow] = useState(() => nowHHmmInCalendarTimezone());
  useEffect(() => {
    const id = setInterval(() => setNow(nowHHmmInCalendarTimezone()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/**
 * Band 1, "the day's shape": per hotel, who is scheduled, who is in, who is
 * missing -- by name. Mirrors band 1 of the manager app's home
 * (mobile/manager-app/src/app/(app)/index.tsx).
 *
 * The reads fail independently, on purpose -- the /calendar page once hid a
 * working panel behind an unrelated read's error (see the comment above
 * ShiftSummaryPanel there):
 *
 * - Assignments are the band. Their failure is the band's error.
 * - Attendance only refines a person's state; if it fails, everyone shows as
 *   scheduled-not-in with a note, rather than the names disappearing.
 * - The user directory only adds phones and absence names.
 * - Absences carry no hotel_id (a worker is off for the day, not off from a
 *   hotel), so they are one list under the hotels, not split per hotel.
 */
export function ManagerToday({ today }: { today?: string }) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  // Europe/Berlin, never the browser's or UTC's date: a night-shift manager
  // reading a UTC "today" sees yesterday (lib/calendar.ts).
  const day = useMemo(() => today ?? todayKeyInCalendarTimezone(), [today]);
  const now = useBerlinClock();

  const assignments = useWeekAssignments(day);
  const attendance = useAttendance({ from: day, to: day, per_page: 100 });
  const absences = useAbsencesInRange({ from: day, to: day });
  const directory = useUserDirectory(canAct(user, "users:read"));

  const dir = directory.data;
  const days = useMemo(
    () => buildHotelDays(
        (assignments.data ?? []).filter((a) => a.day === day),
        attendance.records,
        dir,
        now,
      ),
    [assignments.data, attendance.records, dir, now, day],
  );
  const off = useMemo(() => absenceNames(absences.data ?? [], dir ?? new Map()), [absences.data, dir]);

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{t("dashboard.todayTitle")}</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {assignments.error ? (
          <p role="alert" className="px-6 py-8 text-center text-sm text-red-600 dark:text-red-400">
            {t("dashboard.todayLoadFailed")}
          </p>
        ) : assignments.isLoading || attendance.isLoading ? (
          <div className="space-y-2 p-4" data-testid="today-skeleton">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-8 w-full dark:bg-gray-800" />
            ))}
          </div>
        ) : days.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-gray-500 dark:text-gray-400">
            {t("calendar.nothingScheduled")}
          </p>
        ) : (
          <HotelDayList days={days} day={day} live />
        )}
        {attendance.error && !assignments.error && (
          <p role="alert" className="border-t border-gray-100 px-4 py-2 text-xs text-red-600 dark:border-gray-800 dark:text-red-400">
            {t("dashboard.attendanceUnavailable")}
          </p>
        )}
        {off.length > 0 && (
          <p className="border-t border-gray-100 px-4 py-3 text-sm text-gray-700 dark:border-gray-800 dark:text-gray-300">
            <span className="font-medium">{t("dashboard.offToday", { count: off.length })}</span>
            {" — "}
            <span className="break-words">{off.join(", ")}</span>
          </p>
        )}
      </CardContent>
    </Card>
  );
}

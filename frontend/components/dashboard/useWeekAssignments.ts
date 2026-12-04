"use client";

import { useMemo } from "react";
import { useAssignmentsInRange } from "@/hooks/useAssignments";
import { addDaysToKey, WEEK_DAYS } from "@/lib/dashboard";

/**
 * The one assignments read behind Today, Tomorrow and the week strip: today
 * through today+6, paged through once. Each band asks with the same range, so
 * SWR serves all three from one cache entry instead of a request per band (or
 * per day). Callers slice out their own day by `assignment.day`, which the
 * server sends as the bare YYYY-MM-DD of a date column.
 */
export function useWeekAssignments(today: string) {
  const range = useMemo(() => ({ from: today, to: addDaysToKey(today, WEEK_DAYS - 1) }), [today]);
  return useAssignmentsInRange(range);
}

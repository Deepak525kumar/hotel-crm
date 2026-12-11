export type AttendanceRange = "all" | "today" | "week" | "month";

/**
 * The day window for an attendance range tag, both ends inclusive, as
 * Europe/Berlin days (pass `localToday()`). "all" is no window -- the web
 * page's original behaviour, kept as the default so nothing old disappears.
 * Mirrors mobile/manager-app `rangeFor`; "week" is the last seven days.
 */
export function attendanceRange(
  range: AttendanceRange,
  today: string,
): { from: string; to: string } | null {
  if (range === "all") return null;
  if (range === "today") return { from: today, to: today };
  if (range === "month") return { from: `${today.slice(0, 8)}01`, to: today };
  const [y, m, d] = today.split("-").map(Number);
  const from = new Date(Date.UTC(y, m - 1, d) - 6 * 86_400_000).toISOString().slice(0, 10);
  return { from, to: today };
}

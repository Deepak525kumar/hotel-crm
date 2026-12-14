"use client";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { CALENDAR_TIMEZONE } from "@/lib/calendar";
import type { DayPerson, HotelDay } from "@/lib/dashboard";
import { Badge } from "@/components/ui";
import { FillGapLinks } from "./FillGapLinks";
import { VerifyAttendanceButton } from "./VerifyAttendanceButton";

function time(iso: string | null): string | null {
  return iso
    ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone: CALENDAR_TIMEZONE })
    : null;
}

function PersonRow({ p, hotelId, day, live }: { p: DayPerson; hotelId: string; day: string; live: boolean }) {
  const { t } = useTranslation();
  const name = p.name ?? "—";
  const shift = p.shiftStart ? `${p.shiftStart}${p.shiftEnd ? `–${p.shiftEnd}` : ""}` : null;
  const highlight = live && p.overdue;

  return (
    <li
      className={
        "flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2" +
        (highlight ? " bg-amber-50 dark:bg-amber-950/40" : "")
      }
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100" title={name}>
          {name}
        </p>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500 dark:text-gray-400">
          {shift && <span className="tabular-nums">{shift}</span>}
          {live && p.state === "in" && p.checkInAt && (
            <span>{t("attendance.checkedInAt", { time: time(p.checkInAt) })}</span>
          )}
          {/* A phone only where someone is missing: that is the call a
              manager makes from here. The number comes from GET /users,
              which serves it to every role holding users:read. */}
          {live && p.state !== "in" && p.phone && (
            <a href={`tel:${p.phone}`} className="text-blue-600 hover:underline dark:text-blue-400">
              {p.phone}
            </a>
          )}
        </p>
      </div>
      {live && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {p.state === "in" && p.late && <Badge tone="warning">{t("status.late")}</Badge>}
          {p.state === "absent" && (
            <Badge tone="danger">{p.noShow ? t("status.noShow") : t("status.absent")}</Badge>
          )}
          {highlight && <Badge tone="warning">{t("dashboard.notYetIn")}</Badge>}
          {p.state === "in" && p.attendanceId && !p.verified && (
            <VerifyAttendanceButton attendanceId={p.attendanceId} label={name} />
          )}
          {p.state === "absent" && (
            <FillGapLinks hotelId={hotelId} day={day} start={p.shiftStart} end={p.shiftEnd} headcount={1} />
          )}
        </div>
      )}
    </li>
  );
}

/** Rows an open hotel shows before "Show all" -- the same as the manager app. */
export const PREVIEW_ROWS = 4;

/**
 * Attention first: absent, overdue, not yet in, late, then everyone in.
 * Mirrors mobile/manager-app HotelDayList (owner report 2026-12-14: a full
 * roster listed every name and pushed the rest of Home out of reach). Only
 * for a live day; a day that has not started keeps its roster order.
 */
export function rankPerson(p: DayPerson): number {
  if (p.state === "absent") return 0;
  if (p.overdue) return 1;
  if (p.state === "notYetIn") return 2;
  if (p.late) return 3;
  return 4;
}

function HotelSection({ h, day, live, startOpen }: { h: HotelDay; day: string; live: boolean; startOpen: boolean }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const sorted = live ? [...h.people].sort((a, b) => rankPerson(a) - rankPerson(b)) : h.people;
  const shown = all ? sorted : sorted.slice(0, PREVIEW_ROWS);
  return (
    <details open={startOpen} className="group min-w-0">
      <summary className="flex min-w-0 cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800">
        <span className="min-w-0 truncate text-sm font-semibold text-gray-900 dark:text-gray-100" title={h.hotelName ?? undefined}>
          <span aria-hidden className="me-2 inline-block transition-transform group-open:rotate-90">›</span>
          {h.hotelName ?? "—"}
        </span>
        <span className="flex flex-wrap gap-1.5 text-xs">
          <Badge tone="neutral">
            {t("dashboard.scheduled")}: {h.counts.scheduled}
          </Badge>
          {live && (
            <>
              <Badge tone="success">
                {t("shifts.checkedIn")}: {h.counts.checkedIn}
              </Badge>
              {h.counts.notYetIn > 0 && (
                <Badge tone="warning">
                  {t("dashboard.notYetIn")}: {h.counts.notYetIn}
                </Badge>
              )}
              {h.counts.absent > 0 && (
                <Badge tone="danger">
                  {t("status.absent")}: {h.counts.absent}
                </Badge>
              )}
            </>
          )}
        </span>
      </summary>
      <ul className="divide-y divide-gray-50 dark:divide-gray-800/60">
        {shown.map((p) => (
          <PersonRow key={p.assignmentId} p={p} hotelId={h.hotelId} day={day} live={live} />
        ))}
      </ul>
      {sorted.length > PREVIEW_ROWS && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="w-full px-4 py-2 text-start text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
        >
          {all ? t("common.showLess") : t("common.showAllCount", { count: sorted.length })}
        </button>
      )}
    </details>
  );
}

/**
 * One collapsible section per hotel: counts in the header, names inside.
 *
 * Native <details>, so open/close is keyboard- and screen-reader-operable.
 * A hotel that needs attention (someone overdue or absent) starts open; a
 * fully staffed one starts closed, so the eye lands on the gaps.
 *
 * `live` is false for a day that has not started: names only, no times
 * against the clock and no actions.
 */
export function HotelDayList({ days, day, live }: { days: HotelDay[]; day: string; live: boolean }) {
  return (
    <div className="divide-y divide-gray-100 dark:divide-gray-800">
      {days.map((h) => (
        <HotelSection
          key={h.hotelId}
          h={h}
          day={day}
          live={live}
          startOpen={(live && h.people.some((p) => p.overdue || p.state === "absent")) || days.length === 1}
        />
      ))}
    </div>
  );
}

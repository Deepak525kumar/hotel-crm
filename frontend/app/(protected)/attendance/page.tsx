"use client";

import { useState } from "react";
import { useAttendance } from "@/hooks/useAttendance";
import { HotelFilter, hotelFilterFor } from "@/components/filters/HotelFilter";
import { useUsersByIds } from "@/hooks/useHotels";
import { AttendanceStatusBadge } from "@/components/attendance/AttendanceStatusBadge";
import { VerificationBadge } from "@/components/attendance/VerificationBadge";
import { formatDateTime, localToday } from "@/lib/format";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { attendanceRange, type AttendanceRange } from "@/lib/attendance-range";
import {
  Card,
  CardContent,
  EmptyState,
  Input,
  Pager,
  PageHeader,
  Select,
  Table,
  THead,
  TBody,
  TableSkeleton,
  TR,
  TH,
  TD,
  TextLink,
} from "@/components/ui";
import type { Attendance, AttendanceStatus } from "@/lib/types";
import { earnedOf, formatMinutes } from "@/lib/room-plan";
import { useTranslation } from "react-i18next";

const STATUS_FILTERS = [
  { value: "", label: "All statuses" },
  { value: "EXPECTED", label: "Expected" },
  { value: "PRESENT", label: "Present" },
  { value: "LATE", label: "Late" },
  { value: "PARTIAL", label: "Partial" },
  { value: "ABSENT", label: "Absent" },
  { value: "EXCUSED", label: "Excused" },
];

const VERIFIED_FILTERS = [
  { value: "", label: "Any" },
  { value: "true", label: "Verified" },
  { value: "false", label: "Unverified" },
];

const PER_PAGE = 20;
const COLUMNS = 8;

function AttendanceRow({ record: r }: { record: Attendance }) {
  // The list nests `worker`; the per-id lookup is only a fallback for a
  // record served without it.
  const peopleById = useUsersByIds(r.worker ? [] : [r.worker_id]);
  const worker = r.worker ?? peopleById.get(r.worker_id);
  const { t } = useTranslation();
  const earned = earnedOf(r);

  return (
    <TR>
      <TD className="font-medium">
        <TextLink href={`/attendance/${r.id}`} className="block">
          {worker ? `${worker.first_name} ${worker.last_name}` : "View record"}
        </TextLink>
      </TD>
      <TD>{r.hotel?.name ?? "—"}</TD>
      <TD>
        <AttendanceStatusBadge status={r.status} />
      </TD>
      <TD>{formatDateTime(r.check_in_at)}</TD>
      <TD>{formatDateTime(r.check_out_at)}</TD>
      <TD className="tabular-nums">{r.minutes_worked !== null && r.minutes_worked !== undefined ? formatMinutes(r.minutes_worked) : "—"}</TD>
      <TD className="tabular-nums" data-testid={`earned-${r.id}`}>
        {earned ? (
          <span title={earned.breakMinutes ? t("roomPlan.includesBreak", { minutes: earned.breakMinutes }) : undefined}>
            {formatMinutes(earned.total)} <span className="text-xs text-gray-500">({t("roomPlan.roomsCount", { count: earned.rooms })})</span>
          </span>
        ) : "—"}
      </TD>
      <TD>
        <VerificationBadge verified={r.is_verified} />
      </TD>
    </TR>
  );
}

export default function AttendancePage() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<AttendanceStatus | "">("");
  const [verified, setVerified] = useState<"" | "true" | "false">("");
  const [page, setPage] = useState(1);
  // Hotel filter: local state like this page's other filters (none live in
  // the URL). Changing it goes back to page 1 -- staying on page 4 of the old
  // result set shows an empty table for a hotel that does have rows. The id
  // rides in the query object, which is the SWR key, so it refetches.
  const [hotelId, setHotelId] = useState("");
  // Same search and tags as the manager app (2026-12-11). All of them are
  // sent to the server: this list is paged, so filtering the page in hand
  // would report "nobody" while the match sits on page 3.
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [range, setRange] = useState<AttendanceRange>("all");
  const [openOnly, setOpenOnly] = useState(false);
  const span = attendanceRange(range, localToday());
  const onHotelChange = (next: string) => {
    setHotelId(next);
    setPage(1);
  };

  const { records, isLoading, error, hasNext } = useAttendance({
    hotel_id: hotelFilterFor(hotelId),
    ...(span ?? {}),
    q: q || undefined,
    open: openOnly ? "true" : undefined,
    status: status || undefined,
    is_verified: verified === "" ? undefined : verified === "true",
    page,
    per_page: PER_PAGE,
  });

  const onStatusChange = (next: AttendanceStatus | "") => {
    setStatus(next);
    setPage(1);
  };

  const onVerifiedChange = (next: "" | "true" | "false") => {
    setVerified(next);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("nav.attendance")}
        description={t("attendance.pageDescription")}
      />

      <div className="flex flex-col gap-3">
        <div className="w-full sm:max-w-md">
          <Input
            type="search"
            label={t("common.search")}
            placeholder={t("attendance.searchPlaceholder")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("common.filter")}>
          {(
            [
              ["all", t("common.all")],
              ["today", t("common.today")],
              ["week", t("attendance.last7Days")],
              ["month", t("common.thisMonth")],
            ] as const
          ).map(([value, label]) => (
            <Tag
              key={value}
              label={label}
              pressed={range === value}
              onClick={() => {
                setRange(value);
                setPage(1);
              }}
            />
          ))}
          <Tag
            label={t("attendance.stillCheckedIn")}
            pressed={openOnly}
            onClick={() => {
              setOpenOnly((v) => !v);
              setPage(1);
            }}
          />
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full sm:w-48">
          <Select
            label={t("fields.status")}
            value={status}
            onChange={(e) => onStatusChange(e.target.value as AttendanceStatus | "")}
            options={STATUS_FILTERS}
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            label={t("assignments.verification")}
            value={verified}
            onChange={(e) =>
              onVerifiedChange(e.target.value as "" | "true" | "false")
            }
            options={VERIFIED_FILTERS}
          />
        </div>
        <HotelFilter
          className="w-full sm:w-64"
          value={hotelId}
          onChange={onHotelChange}
        />
      </div>

      <Card>
        <CardContent className="p-0">
          {error ? (
            <div className="px-6 py-10 text-center text-sm text-red-600">
              {t("attendance.loadFailed")}
            </div>
          ) : (
            <Table aria-label={t("attendance.records")}>
              <THead>
                <tr>
                  <TH>{t("fields.worker")}</TH>
                  <TH>{t("fields.hotel")}</TH>
                  <TH>{t("fields.status")}</TH>
                  <TH>{t("assignments.checkInLabel")}</TH>
                  <TH>{t("assignments.checkOutLabel")}</TH>
                  <TH>{t("roomPlan.clockTime")}</TH>
                  <TH>{t("roomPlan.earned")}</TH>
                  <TH>{t("assignments.verification")}</TH>
                </tr>
              </THead>
              {isLoading ? (
                <TableSkeleton columns={COLUMNS} />
              ) : records.length === 0 ? (
                <TBody>
                  <tr>
                    <TD colSpan={COLUMNS} className="p-0">
                      <EmptyState
                        title={t("attendance.noneFound")}
                        description={
                          status || verified || hotelId || q || openOnly || range !== "all"
                            ? "Try adjusting your filters."
                            : "Records appear once workers check in to their shifts."
                        }
                      />
                    </TD>
                  </tr>
                </TBody>
              ) : (
                <TBody>
                  {records.map((r) => (
                    <AttendanceRow key={r.id} record={r} />
                  ))}
                </TBody>
              )}
            </Table>
          )}
        </CardContent>
      </Card>

      <Pager
        page={page}
        hasNext={hasNext}
        onPageChange={setPage}
        disabled={isLoading}
      />
    </div>
  );
}

/**
 * A filter tag. Toggle semantics come from `aria-pressed`, so a screen reader
 * announces "pressed" rather than reading a colour.
 */
function Tag({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`rounded-full border px-3 py-1 text-sm font-medium ${
        pressed
          ? "border-blue-600 bg-blue-600 text-white"
          : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"
      }`}
    >
      {label}
    </button>
  );
}

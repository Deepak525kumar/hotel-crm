"use client";

import { useState } from "react";
import { useAttendance } from "@/hooks/useAttendance";
import { HotelFilter, hotelFilterFor } from "@/components/filters/HotelFilter";
import { useUsersByIds } from "@/hooks/useHotels";
import { AttendanceStatusBadge } from "@/components/attendance/AttendanceStatusBadge";
import { VerificationBadge } from "@/components/attendance/VerificationBadge";
import { formatDateTime } from "@/lib/format";
import {
  Card,
  CardContent,
  EmptyState,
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
const COLUMNS = 5;

function AttendanceRow({ record: r }: { record: Attendance }) {
  const peopleById = useUsersByIds([r.worker_id]);
  const worker = peopleById.get(r.worker_id);

  return (
    <TR>
      <TD className="font-medium">
        <TextLink href={`/attendance/${r.id}`} className="block">
          {worker ? `${worker.first_name} ${worker.last_name}` : "View record"}
        </TextLink>
      </TD>
      <TD>
        <AttendanceStatusBadge status={r.status} />
      </TD>
      <TD>{formatDateTime(r.check_in_at)}</TD>
      <TD>{formatDateTime(r.check_out_at)}</TD>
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
  const onHotelChange = (next: string) => {
    setHotelId(next);
    setPage(1);
  };

  const { records, isLoading, error, hasNext } = useAttendance({
    hotel_id: hotelFilterFor(hotelId),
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
                  <TH>{t("fields.status")}</TH>
                  <TH>{t("assignments.checkInLabel")}</TH>
                  <TH>{t("assignments.checkOutLabel")}</TH>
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
                          status || verified || hotelId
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

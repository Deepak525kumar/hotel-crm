"use client";

import { useState } from "react";
import Link from "next/link";
import { useWorkRequests } from "@/hooks/useWorkRequests";
import { HotelFilter, hotelFilterFor } from "@/components/filters/HotelFilter";
import { useHotel } from "@/hooks/useHotels";
import { StaffingWriteGate, RoleGate } from "@/components/auth/RoleGate";
import { WorkRequestStatusBadge } from "@/components/work-requests/StatusBadge";
import {
  Button,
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
import type { WorkRequest, WorkRequestStatus } from "@/lib/types";
import { useTranslation } from "react-i18next";

const STATUS_FILTERS = [
  { value: "", label: "All statuses" },
  { value: "DRAFT", label: "Draft" },
  { value: "OPEN", label: "Open" },
  { value: "PARTIALLY_FILLED", label: "Partially filled" },
  { value: "FILLED", label: "Filled" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "EXPIRED", label: "Expired" },
];

const PER_PAGE = 20;
const COLUMNS = 6;

function WorkRequestRow({ request: wr }: { request: WorkRequest }) {
  const { data: hotel } = useHotel(wr.hotel_id);

  return (
    <TR>
      <TD className="font-medium">
        <TextLink href={`/requests/${wr.id}`} className="block">
          {wr.position}
        </TextLink>
      </TD>
      <TD>{hotel?.name ?? "—"}</TD>
      <TD>{wr.shift_date}</TD>
      <TD>
        {wr.shift_start_time}–{wr.shift_end_time}
      </TD>
      <TD>
        {wr.workers_confirmed}/{wr.workers_needed}
      </TD>
      <TD>
        <WorkRequestStatusBadge status={wr.status} />
      </TD>
    </TR>
  );
}

function WorkRequestsPageContent() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<WorkRequestStatus | "">("");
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

  const { requests, isLoading, error, hasNext } = useWorkRequests({
    hotel_id: hotelFilterFor(hotelId),
    status: status || undefined,
    page,
    per_page: PER_PAGE,
  });

  const onStatusChange = (next: WorkRequestStatus | "") => {
    setStatus(next);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("nav.requests")}
        description={t("requests.pageDescription")}
        actions={
          <StaffingWriteGate>
            <Link href="/requests/new">
              <Button>{t("requests.new")}</Button>
            </Link>
          </StaffingWriteGate>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full sm:w-48">
          <Select
            label={t("fields.status")}
            value={status}
            onChange={(e) => onStatusChange(e.target.value as WorkRequestStatus | "")}
            options={STATUS_FILTERS}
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
              {t("requests.loadFailed")}
            </div>
          ) : (
            <Table aria-label={t("nav.requests")}>
              <THead>
                <tr>
                  <TH>{t("jobs.position")}</TH>
                  <TH>{t("fields.hotel")}</TH>
                  <TH>{t("assignments.shiftDate")}</TH>
                  <TH>{t("fields.time")}</TH>
                  <TH>{t("fields.staffing")}</TH>
                  <TH>{t("fields.status")}</TH>
                </tr>
              </THead>
              {isLoading ? (
                <TableSkeleton columns={COLUMNS} />
              ) : requests.length === 0 ? (
                <TBody>
                  <tr>
                    <TD colSpan={COLUMNS} className="p-0">
                      <EmptyState
                        title={t("requests.noneFound")}
                        description={
                          status || hotelId
                            ? "Try adjusting your filters."
                            : "Create a work request to open a shift for staffing."
                        }
                      />
                    </TD>
                  </tr>
                </TBody>
              ) : (
                <TBody>
                  {requests.map((wr) => (
                    <WorkRequestRow key={wr.id} request={wr} />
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
 * Role gate (C11, 2026-12-20 full-traversal audit). Workers and checkers reached the staffing work-request list by URL (WSTAFF-4); it is a management screen with no counterpart in their apps. Job requests offered to staff live under /requests/broadcasts.
 * Client-side only, as every gate here: the server scopes the data itself.
 */
export default function WorkRequestsPage() {
  const { t } = useTranslation();
  return (
    <RoleGate allow={["admin", "manager", "regional_manager"]} fallback={<EmptyState title={t("errors.forbidden")} />}>
      <WorkRequestsPageContent />
    </RoleGate>
  );
}

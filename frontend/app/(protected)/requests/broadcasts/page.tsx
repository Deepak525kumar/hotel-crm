"use client";

import { useState } from "react";
import Link from "next/link";
import { useBroadcasts } from "@/hooks/useWorkRequests";
import { HotelFilter, hotelFilterFor } from "@/components/filters/HotelFilter";
import { skillSlotLabel } from "@/lib/skills";
import { JobDispatchPhase2WriteGate } from "@/components/auth/RoleGate";
import { WorkRequestStatusBadge } from "@/components/work-requests/StatusBadge";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  Pager,
  PageHeader,
  Table,
  THead,
  TBody,
  TableSkeleton,
  TR,
  TH,
  TD,
  TextLink,
} from "@/components/ui";
import { useAuthStore } from "@/stores/auth";
import type { WorkRequest } from "@/lib/types";
import { useTranslation } from "react-i18next";

const PER_PAGE = 20;
const COLUMNS = 5;

function BroadcastRow({ broadcast: wr }: { broadcast: WorkRequest }) {
  const { t } = useTranslation();

  return (
    <TR>
      <TD className="font-medium">
        <TextLink href={`/requests/broadcasts/${wr.id}`} className="block">
          {wr.shift_date}
        </TextLink>
      </TD>
      <TD>{wr.hotel?.name ?? "—"}</TD>
      <TD>
        {wr.shift_start_time}–{wr.shift_end_time}
      </TD>
      <TD>
        {(wr.skill_slots ?? [])
          .map((s) => `${s.confirmed_count}/${s.headcount} ${skillSlotLabel(t, s.skill)}`)
          .join(", ")}
      </TD>
      <TD>
        <WorkRequestStatusBadge status={wr.status} />
      </TD>
    </TR>
  );
}

export default function BroadcastsPage() {
  const { t } = useTranslation();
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
  const role = useAuthStore((s) => s.user?.role);

  const { broadcasts, isLoading, error, hasNext } = useBroadcasts({
    hotel_id: hotelFilterFor(hotelId),
    page,
    per_page: PER_PAGE,
    // Staff-side callers (worker AND checker -- the two roles a broadcast can
    // target) see only what they can still act on. Checker was missing here,
    // so a checker reaching this list saw closed and filled requests mixed in
    // with the open ones, unlike the checker app's Jobs tab.
    ...(role === "worker" || role === "checker"
      ? { status: ["OPEN", "PARTIALLY_FILLED"] }
      : {}),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("nav.broadcasts")}
        description={t("requests.broadcastsDescription")}
        actions={
          <JobDispatchPhase2WriteGate>
            <Link href="/requests/broadcasts/new">
              <Button>{t("requests.newBroadcast")}</Button>
            </Link>
          </JobDispatchPhase2WriteGate>
        }
      />

      {/* No wrapper: HotelFilter renders null for a hotel manager, and an
          empty row would still take a space-y-6 gap above the table. */}
      <HotelFilter
        className="w-full sm:w-64"
        value={hotelId}
        onChange={onHotelChange}
      />

      <Card>
        <CardContent className="p-0">
          {error ? (
            <div className="px-6 py-10 text-center text-sm text-red-600">
              {t("requests.broadcastsLoadFailed")}
            </div>
          ) : (
            <Table aria-label={t("nav.broadcasts")}>
              <THead>
                <tr>
                  <TH>{t("assignments.shiftDate")}</TH>
                  <TH>{t("fields.hotel")}</TH>
                  <TH>{t("fields.time")}</TH>
                  <TH>{t("fields.skills")}</TH>
                  <TH>{t("fields.status")}</TH>
                </tr>
              </THead>
              {isLoading ? (
                <TableSkeleton columns={COLUMNS} />
              ) : broadcasts.length === 0 ? (
                <TBody>
                  <tr>
                    <TD colSpan={COLUMNS} className="p-0">
                      <EmptyState
                        title={t("requests.noBroadcastsFound")}
                        description={t("requests.noBroadcastsDescription")}
                      />
                    </TD>
                  </tr>
                </TBody>
              ) : (
                <TBody>
                  {broadcasts.map((wr) => (
                    <BroadcastRow key={wr.id} broadcast={wr} />
                  ))}
                </TBody>
              )}
            </Table>
          )}
        </CardContent>
      </Card>

      <Pager page={page} hasNext={hasNext} onPageChange={setPage} disabled={isLoading} />
    </div>
  );
}

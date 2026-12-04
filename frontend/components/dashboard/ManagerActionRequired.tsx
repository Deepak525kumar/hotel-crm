"use client";

import { useMemo } from "react";
import useSWR, { mutate } from "swr";
import { useTranslation } from "react-i18next";
import { useAllPayslipRequests } from "@/hooks/usePayslipRequests";
import { useAttendance } from "@/hooks/useAttendance";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import { useUserDirectory } from "@/hooks/useUsers";
import { useOpenBroadcasts } from "@/hooks/useWorkRequests";
import { useAuthStore } from "@/stores/auth";
import { ApiError, employeesApi, hrApi } from "@/lib/api";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { canAct, countUnverified, upcomingOpenJobRequests } from "@/lib/dashboard";
import { formatDate } from "@/lib/format";
import type { PayslipRequest } from "@/lib/types";
import { Button, Card, CardHeader, CardTitle, CardContent, FormError, TextLink, Badge, Skeleton } from "@/components/ui";
import { useDirectionalArrow } from "@/components/ui/BackLink";

const PAGE = 100;
/** Payslip requests handled inline; the rest are one click away on /payslips. */
const INLINE_PAYSLIPS = 3;

/**
 * "Not for me" is a state, not a failure. The review queue answers 403 for an
 * unscoped manager/RM on purpose (see ReviewQueueTable), and job requests 404
 * while FEATURE_JOBDISPATCH_PHASE2 is off. Either is simply nothing to do.
 */
function isNotApplicable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404);
}

/**
 * Marks one payslip request fulfilled with hrApi.fulfilPayrollRequest(), the
 * helper /payslips uses (POST /hr/payroll/:request_id/fulfil,
 * requireRole(admin, manager, regional_manager) + requirePermission('hr:write')).
 * Not confirmed: it records that a payslip was sent, the same one-click
 * action the payslips page offers, and changes nothing the worker sees.
 */
function PayslipRow({ request, name }: { request: PayslipRequest; name: string }) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const action = useAsyncAction();
  const onFulfil = () =>
    action.run(() => hrApi.fulfilPayrollRequest(request.id), {
      onSuccess: () => mutate((key) => Array.isArray(key) && key[0] === "payslip-requests-all"),
      errorMessage: t("dashboard.actionFailed"),
    });
  return (
    <li className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 ps-4 text-xs">
      <span className="min-w-0 truncate text-gray-700 dark:text-gray-300" title={name}>
        {name} · {formatDate(request.period_start)} – {formatDate(request.period_end)}
      </span>
      {canAct(user, "hr:write") && (
        <span className="inline-flex flex-col items-end">
          <Button
            size="sm"
            variant="outline"
            onClick={onFulfil}
            loading={action.pending}
            aria-label={`${t("hr.markFulfilledAction")}: ${name}`}
          >
            {t("hr.markFulfilledAction")}
          </Button>
          <FormError className="text-xs">{action.error}</FormError>
        </span>
      )}
    </li>
  );
}

/**
 * Band 2, "what needs me": only the non-zero items, each a link into the
 * work. Renders nothing when nothing is waiting -- a dashboard full of zeroes
 * teaches people to stop reading it (mobile manager-app home, band 2).
 *
 * The attendance, review-queue and job-request reads use the same SWR keys as
 * ManagerToday, ReviewQueueTable and ManagerOpenJobRequests, so this card adds
 * no requests of its own for them.
 */
export function ManagerActionRequired({ today }: { today?: string }) {
  const { t } = useTranslation();
  const forwardArrow = useDirectionalArrow("forward");
  const user = useAuthStore((s) => s.user);
  const day = useMemo(() => today ?? todayKeyInCalendarTimezone(), [today]);

  const payslips = useAllPayslipRequests({ status: "REQUESTED", limit: PAGE });
  const attendance = useAttendance({ from: day, to: day, per_page: 100 });
  const queue = useSWR("/employees/review-queue", () => employeesApi.getReviewQueue());
  const jobs = useOpenBroadcasts();
  const directory = useUserDirectory(canAct(user, "users:read"));

  const sources = [payslips, attendance, queue, jobs];
  if (sources.some((s) => s.isLoading)) {
    return <Skeleton className="h-24 w-full dark:bg-gray-800" data-testid="needs-me-skeleton" />;
  }

  const unverified = countUnverified(attendance.records);
  const openJobs = upcomingOpenJobRequests(jobs.broadcasts, day).length;
  // A page-sized result means "at least this many"; say so rather than
  // presenting a truncated count as exact.
  const shown = (n: number, full: boolean) => (full ? `${n}+` : String(n));
  const nameOf = (id: string) => {
    const u = directory.data?.get(id);
    return u ? `${u.first_name} ${u.last_name}` : "—";
  };
  const items = [
    {
      key: "payslips",
      label: t("hr.payslipRequests"),
      count: payslips.error ? 0 : payslips.items.length,
      display: shown(payslips.items.length, payslips.hasNext),
      href: "/payslips",
      detail: (
        <ul className="mt-2 space-y-1">
          {payslips.items.slice(0, INLINE_PAYSLIPS).map((r) => (
            <PayslipRow key={r.id} request={r} name={nameOf(r.worker_id)} />
          ))}
        </ul>
      ),
    },
    {
      key: "attendance",
      label: t("dashboard.attendanceToVerify"),
      count: attendance.error ? 0 : unverified,
      display: shown(unverified, attendance.hasNext),
      href: "/attendance",
    },
    {
      key: "review",
      label: t("nav.reviewQueue"),
      count: queue.error ? 0 : queue.data?.length ?? 0,
      display: String(queue.data?.length ?? 0),
      href: "/onboarding/review-queue",
    },
    {
      key: "jobs",
      label: t("dashboard.openJobRequests"),
      count: jobs.error ? 0 : openJobs,
      display: shown(openJobs, jobs.hasNext),
      href: "/requests/broadcasts",
    },
  ].filter((i) => i.count > 0);

  const failed = sources.some((s) => s.error && !isNotApplicable(s.error));

  if (items.length === 0 && !failed) return null;

  return (
    <Card className="min-w-0 border-orange-200 dark:border-orange-900/50">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-orange-800 dark:text-orange-400">{t("dashboard.needsMe")}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-3">
          {items.map((item) => (
            <li key={item.key} className="min-w-0">
              <div className="flex min-w-0 items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-gray-900 dark:text-gray-100">
                  <Badge tone="warning">{item.display}</Badge>
                  <span className="truncate">{item.label}</span>
                </span>
                <TextLink
                  href={item.href}
                  className="shrink-0 text-sm font-medium text-orange-600 hover:text-orange-700 dark:text-orange-400"
                  aria-label={`${item.label}: ${t("dashboard.review")}`}
                >
                  {t("dashboard.review")} {forwardArrow}
                </TextLink>
              </div>
              {"detail" in item && item.detail}
            </li>
          ))}
        </ul>
        {failed && (
          <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-400">
            {t("dashboard.needsMeLoadFailed")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

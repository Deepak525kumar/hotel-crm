"use client";

import { useState } from "react";
import { UserRef } from "@/components/users/UserRef";
import { useParams } from "next/navigation";
import { useWorkRequest } from "@/hooks/useWorkRequests";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import { useHotel } from "@/hooks/useHotels";
import { ApiError, workRequestsApi } from "@/lib/api";
import { StaffingWriteGate, RoleGate } from "@/components/auth/RoleGate";
import { WorkRequestStatusBadge } from "@/components/work-requests/StatusBadge";
import { formatDateTime } from "@/lib/format";
import { useTranslation } from "react-i18next";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataList,
  DataRow,
  FormError,
  Modal,
  PageHeader,
  Skeleton,
  TextLink,
  Textarea,
  EmptyState,
} from "@/components/ui";
import { BackLink } from "@/components/ui/BackLink";

function WorkRequestDetailPageContent() {
  const { t } = useTranslation();
  const params = useParams<{ id: string }>();
  const id = params.id;

  const { data: request, isLoading, error, mutate } = useWorkRequest(id);
  const action = useAsyncAction();
  const { data: hotel } = useHotel(request?.hotel_id);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  const onPublish = () =>
    action.run(() => workRequestsApi.publish(id), {
      key: "publish",
      // Optimistically replace the cached value with the server response.
      onSuccess: (updated) => mutate(updated, { revalidate: false }),
      errorMessage: "Failed to publish. Please try again.",
    });

  const onCancel = () =>
    action.run(
      () => workRequestsApi.cancel(id, cancelReason.trim() || undefined),
      {
        key: "cancel",
        onSuccess: async (updated) => {
          await mutate(updated, { revalidate: false });
          setCancelOpen(false);
          setCancelReason("");
        },
        errorMessage: "Failed to cancel. Please try again.",
      },
    );

  if (isLoading) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Skeleton className="h-4 w-40" />
        <Card>
          <CardContent className="space-y-3">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-40 w-full" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !request) {
    return (
      <div className="space-y-4">
        <BackLink href="/requests" className="text-sm" labelKey="common.backTo.workRequests" />
        <Card>
          <CardContent className="text-sm text-red-600 dark:text-red-400">
            {error instanceof ApiError && error.status === 404
              ? "This work request was not found."
              : "Failed to load this work request."}
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <BackLink href="/requests" className="text-sm" labelKey="common.backTo.workRequests" />
        <PageHeader
          className="mt-2"
          title={
            <span className="flex items-center gap-3">
              {request.position}
              <WorkRequestStatusBadge status={request.status} />
            </span>
          }
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("assignments.shiftDetails")}</CardTitle>
        </CardHeader>
        <CardContent className="py-2">
          <DataList>
            <DataRow
              label={t("fields.hotel")}
              value={
                <TextLink href={`/hotels/${request.hotel_id}`}>
                  {hotel?.name ?? "View hotel"}
                </TextLink>
              }
            />
            <DataRow
              label={t("profile.createdBy")}
              value={
                <UserRef userId={request.created_by_id} fallback="A manager" />
              }
            />
            <DataRow label={t("assignments.shiftDate")} value={request.shift_date} />
            <DataRow
              label={t("fields.time")}
              value={`${request.shift_start_time}–${request.shift_end_time}`}
            />
            <DataRow
              label={t("fields.staffing")}
              value={`${request.workers_confirmed}/${request.workers_needed} confirmed`}
            />
            <DataRow
              label={t("fields.hourlyRate")}
              value={
                request.hourly_rate != null
                  ? `${request.hourly_rate} ${request.currency}`
                  : "—"
              }
            />
            <DataRow
              label={t("requests.published")}
              value={
                request.published_at
                  ? formatDateTime(request.published_at)
                  : "Not published"
              }
            />
            {request.expires_at && (
              <DataRow label={t("requests.expires")} value={formatDateTime(request.expires_at)} />
            )}
            {request.cancellation_reason && (
              <DataRow
                label={t("requests.cancellationReason")}
                value={request.cancellation_reason}
              />
            )}
          </DataList>
        </CardContent>
      </Card>

      {(request.description || request.requirements) && (
        <Card>
          <CardHeader>
            <CardTitle>{t("fields.notes")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-gray-700 dark:text-gray-300">
            {request.description && (
              <div>
                <p className="font-medium text-gray-900 dark:text-gray-100">{t("fields.description")}</p>
                <p className="whitespace-pre-wrap">{request.description}</p>
              </div>
            )}
            {request.requirements && (
              <div>
                <p className="font-medium text-gray-900 dark:text-gray-100">{t("fields.requirements")}</p>
                <p className="whitespace-pre-wrap">{request.requirements}</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <StaffingWriteGate>
        {(() => {
          const canPublish = request.status === "DRAFT";
          const canCancel =
            request.status === "DRAFT" ||
            request.status === "OPEN" ||
            request.status === "PARTIALLY_FILLED";

          if (!canPublish && !canCancel) return null;

          return (
            <Card>
              <CardContent className="flex items-center justify-between gap-4">
                <div className="text-sm text-gray-600 dark:text-gray-400">
                  {canPublish
                    ? "This request is a draft. Publish it to open it for staffing."
                    : "Manage this work request's status."}
                </div>
                <div className="flex shrink-0 gap-2">
                  {canCancel && (
                    <Button
                      variant="outline"
                      onClick={() => setCancelOpen(true)}
                      disabled={action.pending}
                    >
                      {t("common.cancel")}
                    </Button>
                  )}
                  {canPublish && (
                    <Button
                      onClick={onPublish}
                      loading={action.isPending("publish")}
                      disabled={action.isPending("cancel")}
                    >
                      {t("common.publish")}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })()}
      </StaffingWriteGate>

      <FormError>{action.error}</FormError>

      <Modal
        open={cancelOpen}
        onClose={() => {
          if (!action.isPending("cancel")) setCancelOpen(false);
        }}
        title={t("requests.cancelTitle")}
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setCancelOpen(false)}
              disabled={action.isPending("cancel")}
            >
              {t("requests.keepRequest")}
            </Button>
            <Button
              variant="danger"
              onClick={onCancel}
              loading={action.isPending("cancel")}
            >
              {t("requests.cancelRequestAction")}
            </Button>
          </>
        }
      >
        <Textarea
          label={t("fields.reasonOptional")}
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          maxLength={500}
          rows={4}
          placeholder={t("requests.cancelPlaceholder")}
        />
      </Modal>
    </div>
  );
}

/**
 * Role gate (C11, 2026-12-20 full-traversal audit). As /requests (WSTAFF-4).
 * Client-side only, as every gate here: the server scopes the data itself.
 */
export default function WorkRequestDetailPage() {
  const { t } = useTranslation();
  return (
    <RoleGate allow={["admin", "manager", "regional_manager"]} fallback={<EmptyState title={t("errors.forbidden")} />}>
      <WorkRequestDetailPageContent />
    </RoleGate>
  );
}

"use client";

import { mutate } from "swr";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "@/stores/auth";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import { attendanceApi } from "@/lib/api";
import { canAct } from "@/lib/dashboard";
import { Button, FormError } from "@/components/ui";

/**
 * Marks one attendance record verified with attendanceApi.verify(), the
 * helper the attendance pages already use (PATCH /attendance/:id with
 * is_verified). The route carries no requireRole/permission; the service is
 * the boundary and refuses every self-scoped role (worker, checker) on anyone
 * else's record, so this is offered to admin, manager and regional_manager.
 */
export function VerifyAttendanceButton({ attendanceId, label }: { attendanceId: string; label: string }) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const action = useAsyncAction();
  if (!canAct(user)) return null;

  const onVerify = () =>
    action.run(() => attendanceApi.verify(attendanceId), {
      onSuccess: () =>
        // Every attendance list (this band, "needs me", the attendance page)
        // shares the "attendance" key prefix; refresh them all so the
        // to-verify count drops with the click rather than on the next poll.
        mutate((key) => Array.isArray(key) && key[0] === "attendance"),
      errorMessage: t("dashboard.actionFailed"),
    });

  return (
    <span className="inline-flex flex-col items-end">
      <Button
        size="sm"
        variant="outline"
        onClick={onVerify}
        loading={action.pending}
        aria-label={`${t("common.verify")}: ${label}`}
      >
        {t("common.verify")}
      </Button>
      <FormError className="text-xs">{action.error}</FormError>
    </span>
  );
}

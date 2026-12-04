"use client";

import { useState } from "react";
import { mutate } from "swr";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "@/stores/auth";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import { workRequestsApi } from "@/lib/api";
import { canAct } from "@/lib/dashboard";
import { Button, FormError, Modal } from "@/components/ui";

/**
 * Closes an unfilled job request early through
 * workRequestsApi.manualCloseBroadcast(), the helper the request's own page
 * uses (POST /work-requests/broadcasts/:id/close, requireRole(admin, manager,
 * regional_manager) + requirePermission('staffing:write')).
 *
 * Confirmed first. On the detail page the button sits under an explanation of
 * what closing does; in a dashboard list it is one click from a row, and a
 * closed request cannot be reopened.
 */
export function CloseJobRequestButton({ id, label }: { id: string; label: string }) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const [confirming, setConfirming] = useState(false);
  const action = useAsyncAction();
  if (!canAct(user, "staffing:write")) return null;

  const onConfirm = () =>
    action.run(() => workRequestsApi.manualCloseBroadcast(id), {
      onSuccess: async () => {
        setConfirming(false);
        await mutate((key) => Array.isArray(key) && key[0] === "work-requests-broadcasts");
      },
      errorMessage: t("dashboard.actionFailed"),
    });

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setConfirming(true)}
        aria-label={`${t("requests.closeBroadcastTitle")}: ${label}`}
      >
        {t("common.close")}
      </Button>
      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t("requests.closeBroadcastTitle")}
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirming(false)} disabled={action.pending}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" onClick={onConfirm} loading={action.pending}>
              {t("requests.closeBroadcastTitle")}
            </Button>
          </>
        }
      >
        <p className="text-sm text-gray-600 dark:text-gray-400">{label}</p>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">{t("requests.closeBroadcastHint")}</p>
        <FormError className="mt-2">{action.error}</FormError>
      </Modal>
    </>
  );
}

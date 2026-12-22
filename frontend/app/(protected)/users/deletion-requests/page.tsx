"use client";

import { useState } from "react";
import useSWR from "swr";
import { useTranslation } from "react-i18next";
import { RoleGate } from "@/components/auth/RoleGate";
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  FormError,
  Modal,
  PageHeader,
  Table,
  TBody,
  TableSkeleton,
  TD,
  TH,
  THead,
  TR,
} from "@/components/ui";
import { usersApi } from "@/lib/api";
import { formatDayKey } from "@/lib/format";
import type { DeletionRequest } from "@/lib/types";
import { useAsyncAction } from "@/hooks/useAsyncAction";

const COLUMNS = 5;

/**
 * Role labels are looked up through literal keys rather than built from the
 * role string, so the locale-keys-used test can see every key and a typo
 * fails there rather than rendering the raw role name.
 */
function useRoleLabel() {
  const { t } = useTranslation();
  return (role: string) => {
    switch (role) {
      case "admin":
        return t("roles.admin");
      case "manager":
        return t("roles.manager");
      case "regional_manager":
        return t("roles.regionalManager");
      case "worker":
        return t("roles.worker");
      case "checker":
        return t("roles.checker");
      default:
        return role;
    }
  };
}

/**
 * Deletion requests page (A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23).
 * The list is scoped server-side to the requests this caller may complete, so
 * the page shows whatever the API returns without filtering it again. The
 * account is already switched off when the request arrives; completing it is
 * the step that soft-deletes the record, which is why it sits behind a
 * confirmation rather than a single click.
 */
function DeletionRequestsContent() {
  const { t } = useTranslation();
  const roleLabel = useRoleLabel();
  const { data: requests, error, isLoading, mutate } = useSWR(
    ["deletion-requests"],
    () => usersApi.deletionRequests(),
  );
  const action = useAsyncAction();
  const [target, setTarget] = useState<DeletionRequest | null>(null);
  const [completed, setCompleted] = useState(false);

  const closeModal = () => {
    if (action.pending) return;
    setTarget(null);
    action.setError(null);
  };

  const confirm = () => {
    if (!target) return;
    action.run(() => usersApi.completeDeletion(target.id), {
      errorMessage: t("errors.generic"),
      onSuccess: async () => {
        // The row leaves the open list, so refetch it.
        await mutate();
        setCompleted(true);
        setTarget(null);
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("deletionRequests.title")}
        description={t("deletionRequests.description")}
      />

      {completed && (
        <p role="status" className="text-sm text-green-700 dark:text-green-400">
          {t("deletionRequests.completed")}
        </p>
      )}

      <Card>
        <CardContent className="p-0">
          {error ? (
            <div className="px-6 py-10 text-center text-sm text-red-600 dark:text-red-400">
              {t("errors.generic")}
            </div>
          ) : (
            <Table aria-label={t("deletionRequests.title")}>
              <THead>
                <tr>
                  <TH>{t("fields.name")}</TH>
                  <TH>{t("fields.email")}</TH>
                  <TH>{t("fields.role")}</TH>
                  <TH>{t("fields.date")}</TH>
                  <TH>
                    <span className="sr-only">{t("deletionRequests.complete")}</span>
                  </TH>
                </tr>
              </THead>
              {isLoading ? (
                <TableSkeleton columns={COLUMNS} />
              ) : !requests || requests.length === 0 ? (
                <TBody>
                  <tr>
                    <TD colSpan={COLUMNS} className="p-0">
                      <EmptyState title={t("deletionRequests.empty")} />
                    </TD>
                  </tr>
                </TBody>
              ) : (
                <TBody>
                  {requests.map((r) => (
                    <TR key={r.id}>
                      <TD className="font-medium">{r.user.name}</TD>
                      <TD className="text-gray-500 dark:text-gray-400">{r.user.email}</TD>
                      <TD>{roleLabel(r.user.role)}</TD>
                      <TD>
                        {t("deletionRequests.requestedOn", { date: formatDayKey(r.created_at) })}
                      </TD>
                      <TD>
                        <Button
                          variant="outline"
                          onClick={() => {
                            setCompleted(false);
                            setTarget(r);
                          }}
                        >
                          {t("deletionRequests.complete")}
                        </Button>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              )}
            </Table>
          )}
        </CardContent>
      </Card>

      <Modal
        open={target !== null}
        onClose={closeModal}
        title={t("deletionRequests.complete")}
        footer={
          <>
            <Button variant="outline" onClick={closeModal} disabled={action.pending}>
              {t("common.cancel")}
            </Button>
            <Button onClick={confirm} loading={action.pending}>
              {t("deletionRequests.complete")}
            </Button>
          </>
        }
      >
        <p className="text-sm text-gray-700 dark:text-gray-300">
          {target ? t("deletionRequests.completeConfirm", { name: target.user.name }) : null}
        </p>
        <FormError>{action.error}</FormError>
      </Modal>
    </div>
  );
}

/**
 * Roles listed explicitly, not inferred: gates are exact-match strings, so an
 * omitted regional_manager hides the page from exactly the group that reviews
 * requests across several hotels (A3 / owner D2+D21, 2026-12-23).
 */
export default function DeletionRequestsPage() {
  const { t } = useTranslation();
  return (
    <RoleGate
      allow={["admin", "manager", "regional_manager"]}
      fallback={<EmptyState title={t("errors.forbidden")} />}
    >
      <DeletionRequestsContent />
    </RoleGate>
  );
}

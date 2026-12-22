"use client";

import { useState } from "react";
import Link from "next/link";
import { useHotels } from "@/hooks/useHotels";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { HotelWriteGate, RoleGate } from "@/components/auth/RoleGate";
import { useTranslation } from "react-i18next";
import {
  ActiveBadge,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  Pager,
  PageHeader,
  Select,
  Table,
  TBody,
  TableSkeleton,
  TD,
  TH,
  THead,
  TR,
  TextLink,
} from "@/components/ui";

const ACTIVE_FILTERS = [
  { value: "", label: "All hotels" },
  { value: "true", label: "Active" },
  { value: "false", label: "Inactive" },
];

const PER_PAGE = 20;

function HotelsPageContent() {
  const { t } = useTranslation();
  const [searchInput, setSearchInput] = useState("");
  const [active, setActive] = useState("");
  const [page, setPage] = useState(1);
  const search = useDebouncedValue(searchInput.trim(), 300);

  // Reset to the first page whenever a filter changes.
  const onSearchChange = (value: string) => {
    setSearchInput(value);
    setPage(1);
  };
  const onActiveChange = (value: string) => {
    setActive(value);
    setPage(1);
  };

  const { hotels, isLoading, error, hasNext } = useHotels({
    search: search || undefined,
    is_active: (active || undefined) as "true" | "false" | undefined,
    page,
    limit: PER_PAGE,
  });

  const columns = 4;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("nav.hotels")}
        description={t("hotels.pageDescription")}
        actions={
          <HotelWriteGate>
            <Link href="/hotels/new">
              <Button>{t("hotels.new")}</Button>
            </Link>
          </HotelWriteGate>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full sm:max-w-xs">
          <Input
            label={t("common.search")}
            type="search"
            placeholder={t("search.nameOrCity")}
            value={searchInput}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            label={t("fields.status")}
            value={active}
            onChange={(e) => onActiveChange(e.target.value)}
            options={ACTIVE_FILTERS}
          />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {error ? (
            <div className="px-6 py-10 text-center text-sm text-red-600 dark:text-red-400">
              {t("hotels.loadFailed")}
            </div>
          ) : (
            <Table aria-label={t("nav.hotels")}>
              <THead>
                <tr>
                  <TH>{t("fields.name")}</TH>
                  <TH>{t("fields.location")}</TH>
                  <TH>{t("fields.timezone")}</TH>
                  <TH>{t("fields.status")}</TH>
                </tr>
              </THead>
              {isLoading ? (
                <TableSkeleton columns={columns} />
              ) : hotels.length === 0 ? (
                <TBody>
                  <tr>
                    <TD colSpan={columns} className="p-0">
                      <EmptyState
                        title={t("hotels.noneFound")}
                        description={
                          search || active
                            ? "Try adjusting your search or filters."
                            : "Create your first hotel to start staffing shifts."
                        }
                      />
                    </TD>
                  </tr>
                </TBody>
              ) : (
                <TBody>
                  {hotels.map((h) => (
                    <TR key={h.id}>
                      <TD className="font-medium">
                        <TextLink
                          href={`/hotels/${h.id}`}
                          className="block"
                        >
                          {h.name}
                        </TextLink>
                      </TD>
                      <TD>
                        {h.city}, {h.country}
                      </TD>
                      <TD className="text-gray-500 dark:text-gray-400">{h.timezone}</TD>
                      <TD>
                        <div className="flex items-center gap-2">
                          {h.is_active && !h.accepting_jobs ? (
                            <Badge tone="warning">{t("status.paused")}</Badge>
                          ) : (
                            <ActiveBadge active={h.is_active} />
                          )}
                        </div>
                      </TD>
                    </TR>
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
 * Role gate (C11, 2026-12-20 full-traversal audit). Workers saw every hotel's address and manager ids by typing /hotels (WSTAFF-3); the worker app has no hotels screen. Checkers keep it: the server already limits them to their group plus today's rostered hotels (D22).
 * Client-side only, as every gate here: the server scopes the data itself.
 */
export default function HotelsPage() {
  const { t } = useTranslation();
  return (
    <RoleGate allow={["admin", "manager", "regional_manager", "checker"]} fallback={<EmptyState title={t("errors.forbidden")} />}>
      <HotelsPageContent />
    </RoleGate>
  );
}

"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { readPlacePrefill } from "@/lib/dashboard";
import { useHotelOptions } from "@/hooks/useWorkRequests";
import { useShiftWorkerOptions, useHotel } from "@/hooks/useHotels";
import { localToday } from "@/lib/format";
import { assignmentsApi, ApiError } from "@/lib/api";
import { StaffingWriteGate } from "@/components/auth/RoleGate";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormError,
  Input,
  PageHeader,
  Select,
} from "@/components/ui";
import { BackLink } from "@/components/ui/BackLink";
import type { CreateCalendarEntryInput } from "@/lib/types";
import { useTranslation } from "react-i18next";

interface FormState {
  hotel_id: string;
  worker_id: string;
  day: string;
}

const INITIAL: FormState = {
  hotel_id: "",
  worker_id: "",
  day: "",
};

function NewCalendarEntryForm() {
  const { t } = useTranslation();
  const router = useRouter();
  const { hotels, isLoading: hotelsLoading } = useHotelOptions();
  
  const searchParams = useSearchParams();
  // Prefill from the dashboard's "Place a worker" link for a gap. Initial
  // state only; the worker is always chosen here, from this form's own
  // eligible-worker list.
  const [form, setForm] = useState<FormState>(() => {
    const p = readPlacePrefill(searchParams);
    return { ...INITIAL, hotel_id: p.hotel_id ?? INITIAL.hotel_id, day: p.day ?? INITIAL.day };
  });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: selectedHotel } = useHotel(form.hotel_id);
  const { users: workers, isLoading: workersLoading } = useShiftWorkerOptions({
    hotel_id: form.hotel_id || undefined,
  });

  const today = selectedHotel
    ? new Date().toLocaleDateString("en-CA", { timeZone: selectedHotel.timezone })
    : localToday();

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const valid = form.hotel_id && form.worker_id && form.day;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setError(null);
    setSubmitting(true);

    const input: CreateCalendarEntryInput = {
      hotel_id: form.hotel_id,
      worker_id: form.worker_id,
      day: form.day,
    };

    try {
      await assignmentsApi.createCalendarEntry(input);
      router.replace("/assignments");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Something went wrong. Please try again.",
      );
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <BackLink href="/assignments" className="text-sm" labelKey="common.backTo.assignments" />
        <PageHeader
          className="mt-2"
          title={t("assignments.placeOnCalendarTitle")}
          description={t("assignments.placeOnCalendarDescription")}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("assignments.placementDetails")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <Select
              label={t("fields.hotel")}
              required
              value={form.hotel_id}
              onChange={(e) => set("hotel_id", e.target.value)}
              placeholder={hotelsLoading ? "Loading hotels…" : "Select a hotel"}
            >
              {hotels.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name} — {h.city}, {h.country}
                </option>
              ))}
            </Select>

            <Select
              label={t("fields.worker")}
              required
              value={form.worker_id}
              onChange={(e) => set("worker_id", e.target.value)}
              placeholder={workersLoading ? "Loading workers…" : "Select a worker"}
            >
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.first_name} {w.last_name} — {w.email}
                </option>
              ))}
            </Select>

            <Input
              label={t("common.day")}
              type="date"
              required
              min={today}
              value={form.day}
              onChange={(e) => set("day", e.target.value)}
            />

            <FormError>{error}</FormError>

            <div className="flex justify-end gap-3 pt-2">
              <Button type="submit" loading={submitting} disabled={submitting || !valid}>
                {t("requests.placeWorkerAction")}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function NewCalendarEntryPage() {
  const { t } = useTranslation();
  return (
    <StaffingWriteGate
      fallback={
        <div className="mx-auto max-w-2xl">
          <Card>
            <CardContent className="text-sm text-gray-500 dark:text-gray-400">
              {t("requests.adminOnlyPlaceOnCalendar")}
            </CardContent>
          </Card>
        </div>
      }
    >
      {/* useSearchParams() needs a Suspense boundary or the route bails out
          of prerendering at build time. */}
      <Suspense fallback={null}>
        <NewCalendarEntryForm />
      </Suspense>
    </StaffingWriteGate>
  );
}

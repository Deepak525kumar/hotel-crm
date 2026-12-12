"use client";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useSWR from "swr";
import { RoleGate } from "@/components/auth/RoleGate";
import { housekeepingApi } from "@/lib/api";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";
import { parseRoomList } from "@/lib/room-list";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  FormError,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
} from "@/components/ui";
import type { BoardFloor, BoardRoom, RoomCleaningStatus, RoomOccupancy } from "@/lib/types";

/**
 * Room board for managers (ADR-076, step 2 of ROOM_BOARD_PLAN).
 *
 * Two jobs, one page:
 *  - Today: the manager saves each room's occupancy for a day (per room, per
 *    floor, or copied from the day before) and can see who is cleaning what.
 *  - Room setup: paste the hotel's floors and rooms once.
 *
 * The hotel list comes from the board response itself, which the server has
 * already scoped (manager: their hotel; RM: their group; admin: all), so
 * there is no second request and no client-side scope logic to get wrong.
 * Workers and checkers never see this page: they use the mobile apps.
 */

const OCCUPANCIES: RoomOccupancy[] = ["DEPARTURE", "STAYOVER", "DEPARTURE_ARRIVAL", "ARRIVAL", "OCCUPIED", "VACANT"];
// What a manager may set by hand. IN_PROGRESS / INSPECTION come only from the
// cleaning flow; the server refuses them (housekeeping service FLOW_ONLY).
const MANAGER_STATUSES: RoomCleaningStatus[] = ["UNCLEAN", "CLEAN", "DND", "OUT_OF_ORDER", "OUT_OF_SERVICE", "NO_SERVICE"];

export const STATUS_TONE: Record<RoomCleaningStatus, "neutral" | "success" | "warning" | "danger" | "info"> = {
  UNCLEAN: "danger",
  IN_PROGRESS: "warning",
  INSPECTION: "info",
  CLEAN: "success",
  DND: "neutral",
  OUT_OF_ORDER: "neutral",
  OUT_OF_SERVICE: "neutral",
  NO_SERVICE: "neutral",
};

function previousDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export default function HousekeepingPage() {
  const { t } = useTranslation();
  return (
    <RoleGate allow={["admin", "manager", "regional_manager"]} fallback={<EmptyState title={t("housekeeping.managersOnly")} />}>
      <HousekeepingContent />
    </RoleGate>
  );
}

function HousekeepingContent() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<"board" | "setup">("board");
  const [hotelId, setHotelId] = useState("");
  const [day, setDay] = useState(todayKeyInCalendarTimezone());

  const { data: board, error, isLoading, mutate } = useSWR(
    ["housekeeping-board", hotelId, day],
    () => housekeepingApi.board({ hotel_id: hotelId || undefined, day }),
  );
  // The server opens a hotel by itself when the caller has exactly one.
  const activeHotelId = hotelId || board?.hotel?.id || "";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title={t("housekeeping.title")} description={t("housekeeping.description")} />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        {(board?.hotels.length ?? 0) > 1 && (
          <div className="w-full sm:w-64">
            <Select label={t("fields.hotel")} value={activeHotelId} onChange={(e) => setHotelId(e.target.value)}>
              <option value="">{t("housekeeping.pickHotel")}</option>
              {board!.hotels.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </Select>
          </div>
        )}
        <div className="flex gap-2" role="tablist">
          <Button variant={tab === "board" ? "primary" : "outline"} role="tab" aria-selected={tab === "board"} onClick={() => setTab("board")}>
            {t("housekeeping.tabBoard")}
          </Button>
          <Button variant={tab === "setup" ? "primary" : "outline"} role="tab" aria-selected={tab === "setup"} onClick={() => setTab("setup")}>
            {t("housekeeping.tabSetup")}
          </Button>
        </div>
      </div>

      {error && <FormError>{(error as Error).message}</FormError>}
      {isLoading && <Skeleton className="h-40 w-full" />}
      {board && !activeHotelId && <EmptyState title={t("housekeeping.pickHotel")} />}

      {board && activeHotelId && tab === "board" && (
        <BoardTab hotelId={activeHotelId} day={day} onDay={setDay} floors={board.floors} onSaved={() => mutate()} />
      )}
      {activeHotelId && tab === "setup" && <SetupTab hotelId={activeHotelId} onImported={() => mutate()} />}
    </div>
  );
}

// ---------------------------------------------------------------- board ---

function BoardTab({ hotelId, day, onDay, floors, onSaved }: {
  hotelId: string; day: string; onDay: (d: string) => void; floors: BoardFloor[]; onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { run, isPending, error } = useAsyncAction();
  // Unsaved occupancy edits, by room number (what the API takes).
  const [edits, setEdits] = useState<Record<string, RoomOccupancy>>({});
  const [result, setResult] = useState<string | null>(null);

  const changed = Object.keys(edits).length;
  const setFloor = (floor: BoardFloor, occ: RoomOccupancy) =>
    setEdits((e) => ({ ...e, ...Object.fromEntries(floor.rooms.map((r) => [r.number, occ])) }));

  const save = () =>
    run(
      () => housekeepingApi.setOccupancy({ hotel_id: hotelId, day, rooms: Object.entries(edits).map(([room, occupancy]) => ({ room, occupancy })) }),
      {
        key: "save",
        onSuccess: (r) => {
          setEdits({});
          setResult(t("housekeeping.saved", { count: r.updated, unclean: r.marked_unclean }) + (r.unknown.length ? ` ${t("housekeeping.unknownRooms", { rooms: r.unknown.join(", ") })}` : ""));
          onSaved();
        },
      },
    );

  // Fills the edits with the previous day's occupancy; nothing is saved
  // until the manager presses Save, so they can adjust first.
  const copyYesterday = () =>
    run(() => housekeepingApi.board({ hotel_id: hotelId, day: previousDay(day) }), {
      key: "copy",
      onSuccess: (prev) => {
        const next: Record<string, RoomOccupancy> = {};
        prev.floors.forEach((f) => f.rooms.forEach((r) => { if (r.occupancy) next[r.number] = r.occupancy; }));
        setEdits(next);
        setResult(Object.keys(next).length ? null : t("housekeeping.nothingYesterday"));
      },
    });

  if (floors.length === 0) return <EmptyState title={t("housekeeping.noRoomsYet")} description={t("housekeeping.noRoomsYetHint")} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="w-full sm:w-48">
          <Input type="date" label={t("housekeeping.day")} value={day} onChange={(e) => { if (e.target.value) { onDay(e.target.value); setEdits({}); setResult(null); } }} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={copyYesterday} disabled={isPending()}>{t("housekeeping.copyYesterday")}</Button>
          {changed > 0 && <Button variant="ghost" onClick={() => setEdits({})}>{t("housekeeping.discard")}</Button>}
          <Button onClick={save} disabled={changed === 0 || isPending()}>
            {isPending("save") ? t("common.saving") : t("housekeeping.saveOccupancy", { count: changed })}
          </Button>
        </div>
      </div>
      {error && <FormError>{error}</FormError>}
      {result && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">{result}</p>}

      {floors.map((floor) => (
        <Card key={floor.id} className="min-w-0">
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <CardTitle>{floor.name}</CardTitle>
              <p className="text-xs text-gray-500">
                {t("housekeeping.floorCounts", { dep: floor.counts.departures, stay: floor.counts.stayovers, arr: floor.counts.arrivals, unclean: floor.counts.unclean, insp: floor.counts.inspection })}
              </p>
            </div>
            <div className="w-full sm:w-56">
              <Select aria-label={t("housekeeping.setFloor", { floor: floor.name })} value="" onChange={(e) => e.target.value && setFloor(floor, e.target.value as RoomOccupancy)}>
                <option value="">{t("housekeeping.setFloor", { floor: floor.name })}</option>
                {OCCUPANCIES.map((o) => <option key={o} value={o}>{t(`housekeeping.occupancy.${o}`)}</option>)}
              </Select>
            </div>
          </CardHeader>
          <CardContent className="py-0">
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {floor.rooms.map((room) => (
                <RoomRow key={room.room_id} room={room} day={day} edit={edits[room.number]}
                  onEdit={(o) => setEdits((e) => ({ ...e, [room.number]: o }))} onStatusSaved={onSaved} />
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function RoomRow({ room, day, edit, onEdit, onStatusSaved }: {
  room: BoardRoom; day: string; edit?: RoomOccupancy; onEdit: (o: RoomOccupancy) => void; onStatusSaved: () => void;
}) {
  const { t } = useTranslation();
  const { run, isPending, error } = useAsyncAction();
  const occupancy = edit ?? room.occupancy ?? "";
  const setStatus = (status: RoomCleaningStatus) =>
    run(() => housekeepingApi.setStatus(room.room_id, { status, day }), { key: "status", onSuccess: onStatusSaved });

  return (
    <li className="flex min-w-0 flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="w-16 shrink-0 font-semibold">{room.number}</span>
        {room.cleaning_status ? (
          <Badge tone={STATUS_TONE[room.cleaning_status]}>{t(`housekeeping.status.${room.cleaning_status}`)}</Badge>
        ) : (
          <Badge tone="neutral">{t("housekeeping.notSet")}</Badge>
        )}
        {room.cleaned_by && <span className="truncate text-xs text-gray-500">{room.cleaned_by.name}</span>}
      </div>
      <div className="flex gap-2">
        <Select aria-label={t("housekeeping.occupancyFor", { room: room.number })} className={edit ? "ring-2 ring-blue-400" : undefined}
          value={occupancy} onChange={(e) => e.target.value && onEdit(e.target.value as RoomOccupancy)}>
          <option value="" disabled>{t("housekeeping.notSet")}</option>
          {OCCUPANCIES.map((o) => <option key={o} value={o}>{t(`housekeeping.occupancy.${o}`)}</option>)}
        </Select>
        <Select aria-label={t("housekeeping.statusFor", { room: room.number })} value="" disabled={isPending()}
          onChange={(e) => e.target.value && setStatus(e.target.value as RoomCleaningStatus)}>
          <option value="">{t("housekeeping.changeStatus")}</option>
          {MANAGER_STATUSES.filter((s) => s !== room.cleaning_status).map((s) => (
            <option key={s} value={s}>{t(`housekeeping.status.${s}`)}</option>
          ))}
        </Select>
      </div>
      {error && <FormError>{error}</FormError>}
    </li>
  );
}

// ---------------------------------------------------------------- setup ---

function SetupTab({ hotelId, onImported }: { hotelId: string; onImported: () => void }) {
  const { t } = useTranslation();
  const { run, isPending, error } = useAsyncAction();
  const [text, setText] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const { data: setup, mutate } = useSWR(["housekeeping-setup", hotelId], () => housekeepingApi.setup(hotelId));
  const { data: readiness } = useSWR(["housekeeping-readiness"], () => housekeepingApi.readiness());
  const parsed = useMemo(() => parseRoomList(text), [text]);

  const importRooms = () =>
    run(() => housekeepingApi.importRooms(hotelId, parsed.rooms), {
      key: "import",
      onSuccess: (r) => {
        setResult(t("housekeeping.imported", { created: r.created, updated: r.updated, unchanged: r.unchanged }));
        setText("");
        mutate();
        onImported();
      },
    });

  // A draft from room numbers workers already typed here; the manager puts
  // them on floors before importing. Nothing is saved by this.
  const loadHistory = () =>
    run(() => housekeepingApi.seedFromHistory(hotelId), {
      key: "seed",
      onSuccess: (r) => {
        if (!r.rooms.length) return setResult(t("housekeeping.historyEmpty"));
        setText((cur) => `${cur ? `${cur}\n` : ""}${t("housekeeping.floorPlaceholder")}: ${r.rooms.join(", ")}`);
      },
    });

  const toggle = (roomId: string, active: boolean) =>
    run(() => housekeepingApi.updateRoom(roomId, { active }), { key: roomId, onSuccess: () => { mutate(); onImported(); } });

  return (
    <div className="space-y-4">
      {readiness && (
        <p className="text-sm text-gray-600 dark:text-gray-300">{t("housekeeping.readiness", { ready: readiness.ready, total: readiness.total })}</p>
      )}
      <Card>
        <CardHeader><CardTitle>{t("housekeeping.addRooms")}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Textarea label={t("housekeeping.pasteLabel")} hint={t("housekeeping.pasteHint")} rows={6} value={text}
            onChange={(e) => setText(e.target.value)} placeholder={"1. OG: 101-112\n2. OG: 201-212, 214\nLobby;Reception"} />
          {text.trim() && (
            <p className="text-sm">{t("housekeeping.preview", { rooms: parsed.rooms.length, floors: new Set(parsed.rooms.map((r) => r.floor)).size })}</p>
          )}
          {parsed.errors.length > 0 && (
            <ul className="text-sm text-red-600">
              {parsed.errors.slice(0, 10).map((e) => <li key={`${e.line}-${e.reason}`}>{t("housekeeping.lineError", { line: e.line, reason: e.reason })}</li>)}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Button onClick={importRooms} disabled={!parsed.rooms.length || parsed.errors.length > 0 || isPending()}>
              {isPending("import") ? t("common.saving") : t("housekeeping.importRooms", { count: parsed.rooms.length })}
            </Button>
            <Button variant="outline" onClick={loadHistory} disabled={isPending()}>{t("housekeeping.fromHistory")}</Button>
          </div>
          {error && <FormError>{error}</FormError>}
          {result && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">{result}</p>}
        </CardContent>
      </Card>

      {setup?.floors.map((f) => (
        <Card key={f.id} className="min-w-0">
          <CardHeader><CardTitle>{f.name}</CardTitle></CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {f.rooms.map((r) => (
              <button key={r.id} type="button" onClick={() => toggle(r.id, !r.active)} disabled={isPending()}
                title={r.active ? t("housekeeping.deactivate") : t("housekeeping.reactivate")}
                className={`rounded border px-2 py-1 text-sm ${r.active ? "border-gray-300" : "border-dashed border-gray-300 text-gray-400 line-through"}`}>
                {r.number}
              </button>
            ))}
          </CardContent>
        </Card>
      ))}
      {setup && setup.floors.length > 0 && <p className="text-xs text-gray-500">{t("housekeeping.toggleHint")}</p>}
    </div>
  );
}

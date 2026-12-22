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
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  FormError,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
} from "@/components/ui";
import type { AssignRoomsResult, BoardFloor, BoardRoom, RoomCleaningStatus, RoomOccupancy } from "@/lib/types";
import {
  ROOM_FILTERS,
  formatMinutes,
  idealOf,
  isAssignable,
  loadByWorker,
  matchesFilter,
  timeTone,
  FALLBACK_ROOM_MINUTES,
  type RoomFilter,
  type WorkerLoad,
} from "@/lib/room-plan";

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


/** Calendar arithmetic on a YYYY-MM-DD key, at UTC noon so DST cannot move it. */
export function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

// The server's windows (housekeeping service): the board reads 400 days back
// and 60 ahead; occupancy and status WRITES only 7 back. Without these the
// manager could edit a day 10 back and learn it was refused only on Save.
export const READ_BACK = 400;
export const WRITE_BACK = 7;
export const AHEAD = 60;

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
  const [day, setDay] = useState(() => todayKeyInCalendarTimezone());

  const today = todayKeyInCalendarTimezone();
  const { data: board, error, isLoading, mutate } = useSWR(
    ["housekeeping-board", hotelId, day],
    () => housekeepingApi.board({ hotel_id: hotelId || undefined, day }),
    // Keeps the hotel picker and date on screen while the next day loads,
    // instead of flashing a skeleton on every step.
    { keepPreviousData: true },
  );
  // The server opens a hotel by itself when the caller has exactly one.
  const activeHotelId = hotelId || board?.hotel?.id || "";
  // With keepPreviousData, `board` can still be the PREVIOUS hotel or day.
  // Never hand that to the board: its rooms would be edited and saved as if
  // they belonged to the new selection (review 2026-12-13, H1).
  const current = board && board.day === day && (!hotelId || board.hotel?.id === hotelId) ? board : undefined;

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
        {tab === "board" && (
          <div className="w-full sm:w-48">
            <Input type="date" label={t("housekeeping.day")} value={day}
              min={shiftDay(today, -READ_BACK)} max={shiftDay(today, AHEAD)}
              onChange={(e) => e.target.value && setDay(e.target.value)} />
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
      {(isLoading || (board && !current && activeHotelId)) && tab === "board" && <Skeleton className="h-40 w-full" />}
      {board && !activeHotelId && <EmptyState title={t("housekeeping.pickHotel")} />}

      {/* Keyed by hotel AND day: unsaved edits, a copy still in flight and a
          save's result all belong to one selection and must not survive a
          switch (H1, M1, L11 in the 2026-12-13 review). */}
      {current && activeHotelId && tab === "board" && (
        <BoardTab key={`${activeHotelId}|${day}`} hotelId={activeHotelId} day={day}
          editable={day >= shiftDay(today, -WRITE_BACK) && day <= shiftDay(today, AHEAD)}
          floors={current.floors} staff={current.staff ?? []} onSaved={() => mutate()} />
      )}
      {activeHotelId && tab === "setup" && <SetupTab key={activeHotelId} hotelId={activeHotelId} onImported={() => mutate()} />}
    </div>
  );
}

// ---------------------------------------------------------------- board ---

type Staff = Array<{ id: string; name: string }>;

function BoardTab({ hotelId, day, editable, floors, staff, onSaved }: {
  hotelId: string; day: string; editable: boolean; floors: BoardFloor[]; staff: Staff; onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { run, isPending, error } = useAsyncAction();
  // Unsaved occupancy edits, by room number (what the API takes).
  const [edits, setEdits] = useState<Record<string, RoomOccupancy>>({});
  const [result, setResult] = useState<string | null>(null);
  const [filter, setFilter] = useState<RoomFilter>("all");
  // Multi-select (owner, 2026-12-15): pick rooms, then assign / set minutes
  // for all of them at once. Keyed by room number, which the API takes.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [openRoom, setOpenRoom] = useState<BoardRoom | null>(null);

  const changed = Object.keys(edits).length;
  const allRooms = useMemo(() => floors.flatMap((f) => f.rooms.filter((r) => !r.carried_over_from)), [floors]);
  const loads = useMemo(() => loadByWorker(floors, staff), [floors, staff]);
  const unassignedLeft = allRooms.filter((r) => matchesFilter(r, "unassigned")).length;
  // Assignment writes are allowed today .. 14 days ahead (server ASSIGN_FUTURE_DAYS).
  const today = todayKeyInCalendarTimezone();
  const canAssign = editable && day >= today && day <= shiftDay(today, ASSIGN_AHEAD);

  const setFloor = (floor: BoardFloor, occ: RoomOccupancy) =>
    setEdits((e) => ({ ...e, ...Object.fromEntries(floor.rooms.map((r) => [r.number, occ])) }));
  const toggle = (num: string) => setPicked((cur) => {
    const next = new Set(cur);
    if (next.has(num)) next.delete(num); else next.add(num);
    return next;
  });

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
  //  - Values are copied EXACTLY (stated in copyHint). Mapping yesterday's
  //    arrival to today's stayover is a product rule nobody has decided yet.
  //  - Edits the manager already made win; the copy only fills the rest.
  //  - A room already set to that value today is not counted as a change.
  const copyYesterday = () =>
    run(() => housekeepingApi.board({ hotel_id: hotelId, day: shiftDay(day, -1) }), {
      key: "copy",
      onSuccess: (prev) => {
        const todayByNumber = new Map(floors.flatMap((f) => f.rooms.map((r) => [r.number, r.occupancy] as const)));
        const next: Record<string, RoomOccupancy> = {};
        prev.floors.forEach((f) => f.rooms.forEach((r) => {
          if (r.occupancy && todayByNumber.has(r.number) && todayByNumber.get(r.number) !== r.occupancy) next[r.number] = r.occupancy;
        }));
        setEdits((e) => ({ ...next, ...e }));
        setResult(prev.floors.some((f) => f.rooms.some((r) => r.occupancy)) ? null : t("housekeeping.nothingYesterday"));
      },
    });

  // Same people, same rooms as the day before -- only for cleaners on shift
  // today, and never over a room already given to someone (server rules).
  const copyAssignments = () =>
    run(() => housekeepingApi.copyAssignments({ hotel_id: hotelId, from_day: shiftDay(day, -1), to_day: day }), {
      key: "copyAssign",
      onSuccess: (r) => {
        const count = r.assigned.reduce((n, a) => n + a.rooms.length, 0);
        setResult(count === 0 && r.skipped.length === 0 ? t("roomPlan.copyNothing") : t("roomPlan.copied", { count }) + skippedText(t, r.skipped));
        onSaved();
      },
    });

  const assignPicked = (workerId: string | null) =>
    run(() => housekeepingApi.assignRooms({ hotel_id: hotelId, day, rooms: [...picked], ...(workerId ? { worker_id: workerId, action: "assign" as const } : { action: "unassign" as const }) }), {
      key: "assign",
      onSuccess: (r) => {
        setResult(assignResultText(t, r));
        setPicked(new Set());
        setSelecting(false);
        onSaved();
      },
    });

  const minutesPicked = (minutes: number) =>
    run(() => housekeepingApi.setRoomMinutes({ hotel_id: hotelId, minutes, rooms: [...picked] }), {
      key: "minutes",
      onSuccess: (r) => {
        setResult(t("roomPlan.minutesSaved", { count: r.rooms_updated, minutes }));
        setPicked(new Set());
        setSelecting(false);
        onSaved();
      },
    });

  if (floors.length === 0) return <EmptyState title={t("housekeeping.noRoomsYet")} description={t("housekeeping.noRoomsYetHint")} />;

  return (
    <div className="space-y-4">
      {!editable && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">{t("housekeeping.readOnlyDay")}</p>}

      <LoadSummary loads={loads} unassigned={unassignedLeft} />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label={t("roomPlan.filterLabel")}>
          {ROOM_FILTERS.map((f) => {
            const count = allRooms.filter((r) => matchesFilter(r, f)).length;
            return (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
                className={`rounded-full border px-3 py-1 text-sm font-medium transition-colors ${filter === f ? "border-teal-700 bg-teal-700 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"}`}>
                {t(`roomPlan.filter.${f}`)} <span className="opacity-75">{count}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant={selecting ? "secondary" : "outline"} onClick={() => { setSelecting((v) => !v); setPicked(new Set()); }} disabled={!editable}>
            {selecting ? t("roomPlan.doneSelecting") : t("roomPlan.select")}
          </Button>
          <Button variant="outline" onClick={copyAssignments} disabled={!canAssign || isPending()} title={t("roomPlan.copyAssignmentsHint")}>
            {isPending("copyAssign") ? t("common.saving") : t("roomPlan.copyAssignments")}
          </Button>
          <Button variant="outline" onClick={copyYesterday} disabled={!editable || isPending()} title={t("housekeeping.copyHint")}>{t("housekeeping.copyYesterday")}</Button>
          {changed > 0 && <Button variant="ghost" onClick={() => setEdits({})}>{t("housekeeping.discard")}</Button>}
          <Button onClick={save} disabled={!editable || changed === 0 || isPending()}>
            {isPending("save") ? t("common.saving") : t("housekeeping.saveOccupancy", { count: changed })}
          </Button>
        </div>
      </div>

      {selecting && (
        <SelectionBar count={picked.size} staff={staff} canAssign={canAssign} busy={isPending()}
          onAssign={assignPicked} onMinutes={minutesPicked}
          onAllVisible={() => setPicked(new Set(allRooms.filter((r) => matchesFilter(r, filter)).map((r) => r.number)))}
          onClear={() => setPicked(new Set())} />
      )}

      {error && <FormError>{error}</FormError>}
      {result && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">{result}</p>}

      {floors.map((floor) => {
        const shown = floor.rooms.filter((r) => matchesFilter(r, filter));
        if (filter !== "all" && shown.length === 0) return null;
        return (
          <Card key={floor.id} className="min-w-0">
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <CardTitle>{floor.name}</CardTitle>
                <p className="text-xs text-gray-500">
                  {t("housekeeping.floorCounts", { dep: floor.counts.departures, stay: floor.counts.stayovers, arr: floor.counts.arrivals, unclean: floor.counts.unclean, insp: floor.counts.inspection })}
                </p>
              </div>
              <div className="w-full sm:w-56">
                <Select aria-label={t("housekeeping.setFloor", { floor: floor.name })} value="" disabled={!editable} onChange={(e) => e.target.value && setFloor(floor, e.target.value as RoomOccupancy)}>
                  <option value="">{t("housekeeping.setFloor", { floor: floor.name })}</option>
                  {OCCUPANCIES.map((o) => <option key={o} value={o}>{t(`housekeeping.occupancy.${o}`)}</option>)}
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              {/* Tiles, as on the worker/checker/manager apps (owner,
                  2026-12-14): same status colours, so a room looks the same
                  on every screen. Two columns hold German labels at 375px. */}
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {shown.map((room) => (
                  <RoomTile key={room.room_day_id ?? room.room_id} room={room} editable={editable} edit={edits[room.number]}
                    selecting={selecting} picked={picked.has(room.number)} onPick={() => toggle(room.number)}
                    onOpen={() => setOpenRoom(room)}
                    onEdit={(o) => setEdits((e) => ({ ...e, [room.number]: o }))} />
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}

      {openRoom && (
        <RoomPanel key={openRoom.room_id} room={allRooms.find((r) => r.room_id === openRoom.room_id) ?? openRoom}
          hotelId={hotelId} day={day} staff={staff} editable={editable} canAssign={canAssign}
          onClose={() => setOpenRoom(null)} onSaved={onSaved} />
      )}
    </div>
  );
}

// Assignment writes reach 14 days ahead (housekeeping service ASSIGN_FUTURE_DAYS).
export const ASSIGN_AHEAD = 14;

type T = ReturnType<typeof useTranslation>["t"];
function skippedText(t: T, skipped: Array<{ room: string; reason: string }>): string {
  if (skipped.length === 0) return "";
  // The server's reasons are plain sentences ("Ben Beispiel is cleaning it"); shown as sent.
  return ` ${t("roomPlan.skipped", { list: skipped.map((s) => `${s.room} (${s.reason})`).join(", ") })}`;
}
export function assignResultText(t: T, r: AssignRoomsResult): string {
  const head = r.action === "unassign"
    ? t("roomPlan.unassignedCount", { count: r.assigned.length })
    : t("roomPlan.assignedCount", { count: r.assigned.length, name: r.worker?.name ?? "" });
  return head + skippedText(t, r.skipped) + (r.unknown.length ? ` ${t("housekeeping.unknownRooms", { rooms: r.unknown.join(", ") })}` : "");
}

function LoadSummary({ loads, unassigned }: { loads: WorkerLoad[]; unassigned: number }) {
  const { t } = useTranslation();
  if (loads.length === 0 && unassigned === 0) return null;
  const max = Math.max(60, ...loads.map((l) => l.planned_minutes));
  return (
    <Card className="min-w-0">
      <CardHeader><CardTitle>{t("roomPlan.loadTitle")}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        {loads.length === 0 && <p className="text-sm text-gray-600 dark:text-gray-300">{t("roomPlan.nobodyOnShift")}</p>}
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {loads.map((l) => (
            <li key={l.id} data-testid={`load-${l.id}`} className="min-w-0">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium">{l.name}</span>
                <span className="shrink-0 tabular-nums text-gray-600 dark:text-gray-300">
                  {t("roomPlan.loadLine", { rooms: l.rooms, time: formatMinutes(l.planned_minutes), done: l.finished })}
                </span>
              </div>
              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800" aria-hidden>
                <div className="h-full rounded-full bg-teal-600" style={{ width: `${Math.round((l.planned_minutes / max) * 100)}%` }} />
              </div>
              {l.off_shift && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t("roomPlan.offShift")}</p>}
            </li>
          ))}
        </ul>
        <p className="text-sm text-gray-600 dark:text-gray-300">{t("roomPlan.unassignedLeft", { count: unassigned })}</p>
      </CardContent>
    </Card>
  );
}

function SelectionBar({ count, staff, canAssign, busy, onAssign, onMinutes, onAllVisible, onClear }: {
  count: number; staff: Staff; canAssign: boolean; busy: boolean;
  onAssign: (workerId: string | null) => void; onMinutes: (m: number) => void; onAllVisible: () => void; onClear: () => void;
}) {
  const { t } = useTranslation();
  const [minutes, setMinutes] = useState("");
  const m = Number(minutes);
  const minutesOk = Number.isInteger(m) && m >= 1 && m <= 600;
  return (
    <div role="region" aria-label={t("roomPlan.selectionLabel")}
      className="sticky top-2 z-10 flex flex-col gap-3 rounded-lg border border-teal-700 bg-teal-50 p-3 shadow-sm dark:bg-teal-950/60 md:flex-row md:items-end md:flex-wrap">
      <div className="flex items-center gap-2 text-sm font-medium">
        <span>{t("roomPlan.selectedCount", { count })}</span>
        <Button size="sm" variant="ghost" onClick={onAllVisible}>{t("roomPlan.selectShown")}</Button>
        {count > 0 && <Button size="sm" variant="ghost" onClick={onClear}>{t("roomPlan.clear")}</Button>}
      </div>
      <div className="w-full md:w-60">
        <Select label={t("roomPlan.assignTo")} value="" disabled={count === 0 || busy || !canAssign}
          onChange={(e) => { const v = e.target.value; if (v) onAssign(v === "__open" ? null : v); }}>
          <option value="">{staff.length ? t("roomPlan.pickCleaner") : t("roomPlan.nobodyOnShift")}</option>
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          <option value="__open">{t("roomPlan.makeOpen")}</option>
        </Select>
      </div>
      <div className="flex items-end gap-2">
        <div className="w-28">
          <Input type="number" min={1} max={600} label={t("roomPlan.idealMinutes")} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </div>
        <Button onClick={() => onMinutes(m)} disabled={count === 0 || busy || !minutesOk}>{t("roomPlan.setMinutes")}</Button>
      </div>
      {!canAssign && <p className="text-xs text-gray-600 dark:text-gray-300">{t("roomPlan.assignWindow")}</p>}
    </div>
  );
}

// Same tone per status as the apps' tiles (worker-app lib/room-board-style).
export const TILE_CLASS: Record<RoomCleaningStatus | "none", string> = {
  UNCLEAN: "border-red-600 bg-red-50 dark:bg-red-950/40",
  IN_PROGRESS: "border-amber-600 bg-amber-50 dark:bg-amber-950/40",
  INSPECTION: "border-teal-700 bg-teal-50 dark:bg-teal-950/40",
  CLEAN: "border-green-700 bg-green-50 dark:bg-green-950/40",
  DND: "border-gray-300 bg-gray-100 dark:bg-gray-800",
  OUT_OF_ORDER: "border-gray-300 bg-gray-100 dark:bg-gray-800",
  OUT_OF_SERVICE: "border-gray-300 bg-gray-100 dark:bg-gray-800",
  NO_SERVICE: "border-gray-300 bg-gray-100 dark:bg-gray-800",
  none: "border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900",
};

/** Whole minutes from Start to Finish; the apps' cleaningMinutes. */
export function cleaningMinutes(room: Pick<BoardRoom, "cleaning_started_at" | "cleaning_finished_at">): number | null {
  if (!room.cleaning_started_at || !room.cleaning_finished_at) return null;
  const ms = Date.parse(room.cleaning_finished_at) - Date.parse(room.cleaning_started_at);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.max(1, Math.round(ms / 60000));
}

/** "24 / 30 min" once finished (actual from the server, else from the timestamps), else "30 min". */
export function timeLabel(t: T, room: BoardRoom): string {
  const ideal = idealOf(room);
  const actual = room.actual_minutes ?? cleaningMinutes(room);
  return actual !== null ? t("roomPlan.actualOfIdeal", { actual, ideal }) : t("roomBoard.minutesShort", { minutes: ideal });
}

function RoomTile({ room, editable, edit, selecting, picked, onPick, onOpen, onEdit }: {
  room: BoardRoom; editable: boolean; edit?: RoomOccupancy; selecting: boolean; picked: boolean;
  onPick: () => void; onOpen: () => void; onEdit: (o: RoomOccupancy) => void;
}) {
  const { t } = useTranslation();
  const occupancy = edit ?? room.occupancy ?? "";
  const actual = room.actual_minutes ?? cleaningMinutes(room);
  const over = actual !== null && timeTone(actual, idealOf(room)) === "over";

  return (
    <li data-testid={`room-tile-${room.number}`}
      className={`flex min-w-0 flex-col gap-2 rounded-lg border-2 p-3 ${TILE_CLASS[room.cleaning_status ?? "none"]} ${picked ? "ring-2 ring-teal-600 ring-offset-1" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        {selecting ? (
          <label className="flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={picked} onChange={onPick}
              aria-label={t("roomPlan.pickRoom", { room: room.number })} />
            <span className="text-lg font-semibold">{room.number}</span>
          </label>
        ) : (
          <button type="button" onClick={onOpen} className="text-left text-lg font-semibold underline-offset-2 hover:underline"
            aria-label={t("roomPlan.openRoom", { room: room.number })}>
            {room.number}
          </button>
        )}
        {edit && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-blue-500" aria-label={t("housekeeping.unsaved")} />}
      </div>
      <div className="min-w-0 space-y-0.5 text-xs">
        <p className="font-medium">{room.cleaning_status ? t(`housekeeping.status.${room.cleaning_status}`) : t("housekeeping.notSet")}</p>
        {room.cleaned_by && <p className="truncate text-gray-600 dark:text-gray-300">{room.cleaned_by.name}</p>}
        <p className={`truncate ${room.assigned_to ? (room.assignee_on_shift === false ? "text-amber-700 dark:text-amber-400" : "text-gray-800 dark:text-gray-100") : "text-gray-500"}`}
          data-testid={`assignee-${room.number}`}>
          <span aria-hidden>👤</span> {room.assigned_to ? room.assigned_to.name : t("roomPlan.open")}
        </p>
        <p className={over ? "font-medium text-amber-700 dark:text-amber-400" : "text-gray-600 dark:text-gray-300"}><span aria-hidden>⏱</span> {timeLabel(t, room)}</p>
        {room.too_fast && <p className="font-semibold text-amber-700 dark:text-amber-400" data-testid={`too-fast-${room.number}`}><span aria-hidden>⚠</span> {t("housekeeping.tooFast")}</p>}
      </div>
      <Select aria-label={t("housekeeping.occupancyFor", { room: room.number })} className={edit ? "ring-2 ring-blue-400" : undefined}
        value={occupancy} disabled={!editable} onChange={(e) => e.target.value && onEdit(e.target.value as RoomOccupancy)}>
        <option value="" disabled>{t("housekeeping.notSet")}</option>
        {OCCUPANCIES.map((o) => <option key={o} value={o}>{t(`housekeeping.occupancy.${o}`)}</option>)}
      </Select>
    </li>
  );
}

/**
 * One room, everything a manager changes about it (owner, 2026-12-15: "easy
 * and a little more aesthetic"). Each choice saves on tap; the board reloads
 * from the server, so the screen never shows a state that was refused.
 */
function RoomPanel({ room, hotelId, day, staff, editable, canAssign, onClose, onSaved }: {
  room: BoardRoom; hotelId: string; day: string; staff: Staff; editable: boolean; canAssign: boolean; onClose: () => void; onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { run, isPending, error } = useAsyncAction();
  const [minutes, setMinutes] = useState(String(idealOf(room)));
  const [note, setNote] = useState<string | null>(null);
  const finished = room.actual_minutes !== null && room.actual_minutes !== undefined;
  const m = Number(minutes);

  const setStatus = (status: RoomCleaningStatus) =>
    run(() => housekeepingApi.setStatus(room.room_id, { status, day }), { key: `s-${status}`, onSuccess: () => { setNote(null); onSaved(); } });
  const assign = (workerId: string | null) =>
    run(() => housekeepingApi.assignRooms({ hotel_id: hotelId, day, rooms: [room.number], ...(workerId ? { worker_id: workerId, action: "assign" as const } : { action: "unassign" as const }) }), {
      key: `a-${workerId ?? "open"}`,
      onSuccess: (r) => { setNote(r.skipped[0] ? r.skipped[0].reason : null); onSaved(); },
    });
  const saveMinutes = () =>
    run(() => housekeepingApi.setRoomMinutes({ hotel_id: hotelId, minutes: m, rooms: [room.number] }), {
      key: "minutes",
      onSuccess: () => { setNote(t("roomPlan.minutesSaved", { count: 1, minutes: m })); onSaved(); },
    });

  const pill = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${active ? "border-teal-700 bg-teal-700 text-white" : "border-gray-300 bg-white text-gray-800 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"}`;
  const flowOnly = room.cleaning_status === "IN_PROGRESS" || room.cleaning_status === "INSPECTION";
  const assignable = isAssignable(room);

  return (
    <Modal open onClose={onClose} title={t("roomBoard.roomTitle", { room: room.number })}>
      <div className="space-y-5">
        <section aria-labelledby="rp-status">
          <h3 id="rp-status" className="mb-2 text-sm font-semibold">{t("roomBoard.status")}</h3>
          {flowOnly ? (
            <p className="text-sm text-gray-600 dark:text-gray-300">{t(`housekeeping.status.${room.cleaning_status}`)} · {t("roomPlan.flowOnly")}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {MANAGER_STATUSES.map((s) => (
                <button key={s} type="button" className={pill(room.cleaning_status === s)} aria-pressed={room.cleaning_status === s}
                  disabled={!editable || isPending() || room.cleaning_status === s} onClick={() => setStatus(s)}>
                  {t(`housekeeping.status.${s}`)}
                </button>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="rp-assign">
          <h3 id="rp-assign" className="mb-2 text-sm font-semibold">{t("roomPlan.assignedTo")}</h3>
          {!assignable ? (
            <p className="text-sm text-gray-600 dark:text-gray-300">
              {room.assigned_to ? `${room.assigned_to.name} · ` : ""}{t("roomPlan.startedCannotMove")}
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={pill(!room.assigned_to)} aria-pressed={!room.assigned_to}
                disabled={!canAssign || isPending() || !room.assigned_to} onClick={() => assign(null)}>
                {t("roomPlan.open")}
              </button>
              {staff.map((s) => (
                <button key={s.id} type="button" className={pill(room.assigned_to?.id === s.id)} aria-pressed={room.assigned_to?.id === s.id}
                  disabled={!canAssign || isPending() || room.assigned_to?.id === s.id} onClick={() => assign(s.id)}>
                  {s.name}
                </button>
              ))}
              {room.assigned_to && !staff.some((s) => s.id === room.assigned_to!.id) && (
                <span className={`${pill(true)} opacity-80`}>{room.assigned_to.name}</span>
              )}
            </div>
          )}
          {room.assigned_to && room.assignee_on_shift === false && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">{t("roomPlan.assigneeOffShift", { name: room.assigned_to.name })}</p>
          )}
          {staff.length === 0 && assignable && <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">{t("roomPlan.nobodyOnShift")}</p>}
        </section>

        <section aria-labelledby="rp-time">
          <h3 id="rp-time" className="mb-2 text-sm font-semibold">{t("roomPlan.time")}</h3>
          {finished ? (
            <p className="text-sm">{t("roomPlan.tookOfIdeal", { actual: room.actual_minutes, ideal: idealOf(room) })}</p>
          ) : null}
          {room.too_fast ? (
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">{t("housekeeping.tooFast")}</p>
          ) : null}
          <div className="mt-2 flex items-end gap-2">
            <div className="w-32">
              <Input type="number" min={1} max={600} label={t("roomPlan.idealMinutes")} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
            </div>
            <Button variant="outline" onClick={saveMinutes} disabled={isPending() || !Number.isInteger(m) || m < 1 || m > 600 || m === idealOf(room)}>
              {isPending("minutes") ? t("common.saving") : t("common.save")}
            </Button>
          </div>
          <p className="mt-1 text-xs text-gray-500">{t("roomPlan.minutesHint")}</p>
        </section>

        {error && <FormError>{error}</FormError>}
        {note && <p role="status" className="text-sm text-gray-700 dark:text-gray-200">{note}</p>}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- setup ---

function SetupTab({ hotelId, onImported }: { hotelId: string; onImported: () => void }) {
  const { t } = useTranslation();
  const { run, isPending, error } = useAsyncAction();
  const [text, setText] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const { data: setup, mutate } = useSWR(["housekeeping-setup", hotelId], () => housekeepingApi.setup(hotelId));
  const { data: readiness, mutate: mutateReadiness } = useSWR(["housekeeping-readiness"], () => housekeepingApi.readiness());
  const parsed = useMemo(() => parseRoomList(text), [text]);

  const importRooms = () =>
    run(() => housekeepingApi.importRooms(hotelId, parsed.rooms), {
      key: "import",
      onSuccess: (r) => {
        setResult(t("housekeeping.imported", { created: r.created, updated: r.updated, unchanged: r.unchanged }));
        setText("");
        mutate();
        mutateReadiness();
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
    run(() => housekeepingApi.updateRoom(roomId, { active }), { key: roomId, onSuccess: () => { mutate(); mutateReadiness(); onImported(); } });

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
              {parsed.errors.slice(0, 10).map((e, i) => {
                const reason = t(`housekeeping.parse.${e.code}`, e.params);
                return <li key={`${e.line}-${i}`}>{e.line ? t("housekeeping.lineError", { line: e.line, reason }) : reason}</li>;
              })}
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

      {setup && setup.floors.length > 0 && (
        <MinutesDefaults hotelId={hotelId} defaultMinutes={setup.default_room_minutes ?? FALLBACK_ROOM_MINUTES}
          onSaved={() => { mutate(); onImported(); }} />
      )}

      {setup?.floors.map((f) => (
        <Card key={f.id} className="min-w-0">
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <CardTitle>{f.name}</CardTitle>
            <FloorMinutes hotelId={hotelId} floor={f.name} onSaved={() => { mutate(); onImported(); }} />
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {f.rooms.map((r) => (
              <button key={r.id} type="button" onClick={() => toggle(r.id, !r.active)} disabled={isPending()}
                title={r.active ? t("housekeeping.deactivate") : t("housekeeping.reactivate")}
                aria-pressed={r.active}
                aria-label={t("housekeeping.roomToggle", { room: r.number, action: r.active ? t("housekeeping.deactivate") : t("housekeeping.reactivate") })}
                className={`rounded border px-2 py-1 text-sm ${r.active ? "border-gray-300" : "border-dashed border-gray-300 text-gray-400 line-through"}`}>
                {r.number}
                <span className="ml-1 text-xs text-gray-500" data-testid={`minutes-${r.number}`}>
                  {r.ideal_minutes ? t("roomBoard.minutesShort", { minutes: r.ideal_minutes }) : `(${t("roomBoard.minutesShort", { minutes: setup.default_room_minutes ?? FALLBACK_ROOM_MINUTES })})`}
                </span>
              </button>
            ))}
          </CardContent>
        </Card>
      ))}
      {setup && setup.floors.length > 0 && <p className="text-xs text-gray-500">{t("housekeeping.toggleHint")}</p>}
    </div>
  );
}

/** Hotel default minutes: used for every room without its own time. */
function MinutesDefaults({ hotelId, defaultMinutes, onSaved }: { hotelId: string; defaultMinutes: number; onSaved: () => void }) {
  const { t } = useTranslation();
  const { run, isPending, error } = useAsyncAction();
  const [value, setValue] = useState(String(defaultMinutes));
  const [done, setDone] = useState<string | null>(null);
  const m = Number(value);
  const ok = Number.isInteger(m) && m >= 1 && m <= 600;
  const save = (allRooms: boolean) =>
    run(() => housekeepingApi.setRoomMinutes({ hotel_id: hotelId, minutes: m, ...(allRooms ? { all_rooms: true } : { as_default: true }) }), {
      key: allRooms ? "all" : "default",
      onSuccess: (r) => {
        setDone(allRooms ? t("roomPlan.minutesSaved", { count: r.rooms_updated, minutes: m }) : t("roomPlan.defaultSaved", { minutes: m }));
        onSaved();
      },
    });
  return (
    <Card>
      <CardHeader><CardTitle>{t("roomPlan.timesTitle")}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-gray-600 dark:text-gray-300">{t("roomPlan.timesHint")}</p>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-36">
            <Input type="number" min={1} max={600} label={t("roomPlan.defaultMinutes")} value={value} onChange={(e) => setValue(e.target.value)} />
          </div>
          <Button onClick={() => save(false)} disabled={!ok || isPending() || m === defaultMinutes}>{t("roomPlan.saveDefault")}</Button>
          <Button variant="outline" onClick={() => save(true)} disabled={!ok || isPending()}>{t("roomPlan.applyAll")}</Button>
        </div>
        {error && <FormError>{error}</FormError>}
        {done && <p role="status" className="text-sm text-gray-600 dark:text-gray-300">{done}</p>}
      </CardContent>
    </Card>
  );
}

function FloorMinutes({ hotelId, floor, onSaved }: { hotelId: string; floor: string; onSaved: () => void }) {
  const { t } = useTranslation();
  const { run, isPending, error } = useAsyncAction();
  const [value, setValue] = useState("");
  const m = Number(value);
  const ok = Number.isInteger(m) && m >= 1 && m <= 600;
  const save = () =>
    run(() => housekeepingApi.setRoomMinutes({ hotel_id: hotelId, minutes: m, floor }), { key: "floor", onSuccess: () => { setValue(""); onSaved(); } });
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-end gap-2">
        <div className="w-28">
          <Input type="number" min={1} max={600} aria-label={t("roomPlan.floorMinutes", { floor })} placeholder={t("roomPlan.minutesPlaceholder")}
            value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <Button size="sm" variant="outline" onClick={save} disabled={!ok || isPending()}>{t("roomPlan.setForFloor")}</Button>
      </div>
      {error && <FormError>{error}</FormError>}
    </div>
  );
}

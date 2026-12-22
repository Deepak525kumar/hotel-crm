"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { useTranslation } from "react-i18next";
import { housekeepingApi } from "@/lib/api";
import { useAsyncAction } from "@/hooks/useAsyncAction";
import { Button, Card, CardContent, CardHeader, CardTitle, EmptyState, FormError, Modal, Skeleton } from "@/components/ui";
import {
  elapsedMinutes,
  idealOf,
  orderWorkerBoard,
  timeTone,
  workerActions,
} from "@/lib/room-plan";
import type { BoardRoom } from "@/lib/types";

/**
 * The live room board on the web, for the people on site (owner, 2026-12-15:
 * "all the features be available on the managers', workers' and checkers'
 * web").
 *
 *  - worker: their rooms first, then open rooms, then rooms a colleague was
 *    given (locked, with the name), then done. Start / Finish / Undo, with a
 *    timer against the room's ideal time. The server decides every action --
 *    a room someone else reserved is refused there too.
 *  - checker: the rooms waiting for inspection, with who cleaned them and the
 *    time taken against the ideal. Read-only here: inspections are recorded
 *    from the assignment page or the checker app, which carry the photos.
 *
 * The board answers only for a live shift (server: onSiteShifts), so "no
 * hotel" means "not checked in", said in those words.
 */
export function LiveRoomBoard({ mode }: { mode: "worker" | "checker" }) {
  const { t } = useTranslation();
  const { data, error, isLoading, mutate } = useSWR(
    ["live-board", mode],
    () => housekeepingApi.board(mode === "checker" ? { status: "INSPECTION" } : {}),
    { refreshInterval: process.env.NODE_ENV === "test" ? 0 : 10000 },
  );
  const [open, setOpen] = useState<BoardRoom | null>(null);

  if (isLoading) return <Skeleton className="h-32 w-full" />;
  // One failed poll (a phone losing signal mid-shift) must not wipe the
  // board: SWR still holds the last good data, so keep it and say so above
  // (review 2026-12-15). Only with nothing to show is the error the screen.
  if (error && !data) return <FormError>{(error as Error).message}</FormError>;
  if (!data?.hotel) return <EmptyState title={t("roomBoard.checkInFirst")} />;
  const stale = error ? <FormError>{(error as Error).message}</FormError> : null;

  if (mode === "checker") {
    const rooms = data.floors.flatMap((f) => f.rooms);
    return (
      <Card className="min-w-0">
        <CardHeader><CardTitle>{t("roomPlan.waitingTitle", { hotel: data.hotel.name })}</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {stale}
          {rooms.length === 0 ? (
            <p className="text-sm text-gray-600 dark:text-gray-300">{t("roomPlan.nothingWaiting")}</p>
          ) : (
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {rooms.map((r) => <LiveTile key={r.room_day_id ?? r.room_id} room={r} flagTooFast />)}
            </ul>
          )}
        </CardContent>
      </Card>
    );
  }

  const groups = orderWorkerBoard(data.floors);
  const section = (title: string, rooms: BoardRoom[], empty?: string) => (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-200">{title} <span className="font-normal text-gray-500">{rooms.length}</span></h3>
      {rooms.length === 0 ? (
        empty ? <p className="text-sm text-gray-600 dark:text-gray-300">{empty}</p> : null
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {rooms.map((r) => <LiveTile key={r.room_day_id ?? r.room_id} room={r} onOpen={() => setOpen(r)} />)}
        </ul>
      )}
    </section>
  );

  return (
    <Card className="min-w-0">
      <CardHeader><CardTitle>{t("roomPlan.todayAt", { hotel: data.hotel.name })}</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        {stale}
        {section(t("roomBoard.myRooms"), groups.mine, t("roomPlan.noneGiven"))}
        {section(t("roomPlan.openRooms"), groups.open)}
        {groups.reserved.length > 0 && section(t("roomPlan.othersRooms"), groups.reserved)}
        {groups.done.length > 0 && section(t("roomPlan.doneRooms"), groups.done)}
      </CardContent>
      {open && (
        <WorkerRoomDialog room={data.floors.flatMap((f) => f.rooms).find((r) => r.room_id === open.room_id) ?? open}
          onClose={() => setOpen(null)} onChanged={() => mutate()} />
      )}
    </Card>
  );
}

const TONE: Record<string, string> = {
  UNCLEAN: "border-red-600",
  IN_PROGRESS: "border-amber-600",
  INSPECTION: "border-teal-700",
  CLEAN: "border-green-700",
};

/** Re-renders every 30 s while a room is being cleaned, so the timer moves. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

// flagTooFast: the checker's board only. A housekeeper is never shown the
// flag on their own room -- it is a prompt for whoever inspects, not a
// verdict on the person (owner D10, 2026-12-20: accept, flag, pay unchanged).
export function LiveTile({ room, onOpen, flagTooFast = false }: { room: BoardRoom; onOpen?: () => void; flagTooFast?: boolean }) {
  const { t } = useTranslation();
  const cleaning = room.cleaning_status === "IN_PROGRESS";
  const now = useNow(cleaning);
  const ideal = idealOf(room);
  const elapsed = cleaning ? elapsedMinutes(room.cleaning_started_at, now) : null;
  const shown = room.actual_minutes ?? elapsed;
  const over = shown !== null && timeTone(shown, ideal) === "over";
  const locked = !!room.assigned_to && !room.assigned_to_me && room.assignee_on_shift !== false && room.cleaning_status === "UNCLEAN" && !room.cleaned_by;

  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xl font-semibold">{room.number}</span>
        {room.assigned_to_me && <span className="rounded-full bg-teal-700 px-2 py-0.5 text-xs font-medium text-white">{t("roomPlan.mine")}</span>}
        {locked && <span aria-hidden>🔒</span>}
      </div>
      <p className="text-xs font-medium">{room.cleaning_status ? t(`housekeeping.status.${room.cleaning_status}`) : t("roomBoard.statusUnknown")}</p>
      <p className="text-xs text-gray-600 dark:text-gray-300">{room.occupancy ? t(`housekeeping.occupancy.${room.occupancy}`) : t("roomBoard.occupancyUnknown")}</p>
      {locked && <p className="truncate text-xs text-gray-700 dark:text-gray-200">{t("roomPlan.lockedFor", { name: room.assigned_to!.name })}</p>}
      {room.cleaned_by && !room.mine && <p className="truncate text-xs text-gray-600 dark:text-gray-300">{room.cleaned_by.name}</p>}
      {room.carried_over_from && <p className="text-xs text-amber-700 dark:text-amber-400">{t("roomPlan.fromDay", { day: room.carried_over_from })}</p>}
      <p className={`text-xs tabular-nums ${over ? "font-semibold text-amber-700 dark:text-amber-400" : "text-gray-600 dark:text-gray-300"}`} data-testid={`time-${room.number}`}>
        <span aria-hidden>⏱</span> {shown !== null ? t("roomPlan.actualOfIdeal", { actual: shown, ideal }) : t("roomBoard.minutesShort", { minutes: ideal })}
      </p>
      {flagTooFast && room.too_fast && <p className="text-xs font-semibold text-amber-700 dark:text-amber-400" data-testid={`too-fast-${room.number}`}><span aria-hidden>⚠</span> {t("housekeeping.tooFast")}</p>}
    </>
  );
  const cls = `flex min-w-0 flex-col gap-1 rounded-lg border-2 bg-white p-3 text-left dark:bg-gray-900 ${TONE[room.cleaning_status ?? ""] ?? "border-gray-200 dark:border-gray-700"} ${locked ? "opacity-60" : ""}`;
  return (
    <li data-testid={`live-tile-${room.number}`} className="min-w-0">
      {onOpen ? (
        <button type="button" onClick={onOpen} className={`${cls} w-full hover:shadow-sm`} aria-label={t("roomPlan.openRoom", { room: room.number })}>{body}</button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

function WorkerRoomDialog({ room, onClose, onChanged }: { room: BoardRoom; onClose: () => void; onChanged: () => void }) {
  const { t } = useTranslation();
  const { run, isPending, error } = useAsyncAction();
  const [confirmFinish, setConfirmFinish] = useState(false);
  const can = workerActions(room);
  const ideal = idealOf(room);
  const cleaning = room.mine && room.cleaning_status === "IN_PROGRESS";
  const now = useNow(cleaning);
  const elapsed = cleaning ? elapsedMinutes(room.cleaning_started_at, now) : null;
  const act = (key: "start" | "finish" | "undo") =>
    run(
      () => key === "start" ? housekeepingApi.startRoom(room.room_id) : key === "finish" ? housekeepingApi.finishRoom(room.room_id) : housekeepingApi.cancelStart(room.room_id),
      { key, onSuccess: () => { setConfirmFinish(false); onChanged(); if (key !== "start") onClose(); } },
    );

  return (
    <Modal open onClose={onClose} title={t("roomBoard.roomTitle", { room: room.number })}>
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-gray-500">{t("roomBoard.status")}</dt><dd className="font-medium">{room.cleaning_status ? t(`housekeeping.status.${room.cleaning_status}`) : t("roomBoard.statusUnknown")}</dd></div>
          <div><dt className="text-gray-500">{t("roomBoard.occupancy")}</dt><dd className="font-medium">{room.occupancy ? t(`housekeeping.occupancy.${room.occupancy}`) : t("roomBoard.occupancyUnknown")}</dd></div>
          <div><dt className="text-gray-500">{t("roomPlan.idealTime")}</dt><dd className="font-medium">{t("roomBoard.minutesShort", { minutes: ideal })}</dd></div>
          <div><dt className="text-gray-500">{t("roomPlan.assignedTo")}</dt><dd className="font-medium">{room.assigned_to_me ? t("roomBoard.you") : room.assigned_to?.name ?? t("roomPlan.open")}</dd></div>
        </dl>

        {elapsed !== null && (
          <p className={`rounded-md p-3 text-sm font-medium ${timeTone(elapsed, ideal) === "over" ? "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300" : "bg-gray-50 dark:bg-gray-800"}`}>
            {t("roomPlan.elapsed", { actual: elapsed, ideal })}
          </p>
        )}
        {room.actual_minutes !== null && room.actual_minutes !== undefined && (
          <p className="text-sm">{t("roomPlan.tookOfIdeal", { actual: room.actual_minutes, ideal })}</p>
        )}
        {isReservedLocked(room) && <p className="text-sm text-gray-700 dark:text-gray-200">{t("roomPlan.lockedExplain", { name: room.assigned_to!.name })}</p>}
        {room.rework_assignment_id && <p className="text-sm text-amber-800 dark:text-amber-300">{t("roomBoard.sentBack")}</p>}

        {confirmFinish ? (
          <div className="space-y-2 rounded-md border border-teal-700 p-3">
            <p className="text-sm font-medium">{t("roomBoard.finishTitle", { room: room.number })}</p>
            <p className="text-sm text-gray-600 dark:text-gray-300">{t("roomBoard.finishBody")}</p>
            <div className="flex gap-2">
              <Button onClick={() => act("finish")} disabled={isPending()}>{isPending("finish") ? t("common.saving") : t("roomBoard.finish")}</Button>
              <Button variant="ghost" onClick={() => setConfirmFinish(false)}>{t("common.cancel")}</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {can.start && <Button size="lg" onClick={() => act("start")} disabled={isPending()}>{isPending("start") ? t("common.saving") : t("roomBoard.start")}</Button>}
            {can.finish && <Button size="lg" onClick={() => setConfirmFinish(true)} disabled={isPending()}>{t("roomBoard.finish")}</Button>}
            {can.undo && <Button variant="ghost" onClick={() => act("undo")} disabled={isPending()} title={t("roomBoard.cancelStartHint")}>{t("roomBoard.cancelStart")}</Button>}
          </div>
        )}
        {error && <FormError>{error}</FormError>}
      </div>
    </Modal>
  );
}

const isReservedLocked = (r: BoardRoom) =>
  !!r.assigned_to && !r.assigned_to_me && r.assignee_on_shift !== false && r.cleaning_status === "UNCLEAN" && !r.cleaned_by;

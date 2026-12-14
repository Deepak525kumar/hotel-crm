import type { BoardFloor, BoardRoom } from '@hotel-crm/mobile-shared';

/**
 * Room assignment and ideal cleaning time (owner, 2026-12-15) -- the pure part
 * of the room board, kept out of the screens so it can be tested alone.
 * Twin of frontend/lib/room-plan.ts and the other apps' room-plan.ts; keep the
 * copies in step (the same numbers must show on every screen).
 */

/** The hotel default when an older API sends no ideal time. Same as the server. */
export const FALLBACK_ROOM_MINUTES = 30;

/** 150 -> "2h 30m", 45 -> "45m", 120 -> "2h". Matches Orla's formatMinutes. */
export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (h === 0) return `${rest}m`;
  return rest === 0 ? `${h}h` : `${h}h ${rest}m`;
}

export const idealOf = (room: Pick<BoardRoom, "ideal_minutes">): number => room.ideal_minutes ?? FALLBACK_ROOM_MINUTES;

/** Finished = handed in (inspection or clean) by a cleaner. */
export const isFinished = (room: Pick<BoardRoom, "cleaning_status" | "cleaned_by">) =>
  !!room.cleaned_by && (room.cleaning_status === "INSPECTION" || room.cleaning_status === "CLEAN");

/** A room nobody has started yet -- the only kind the server lets a manager (re)assign. */
export const isAssignable = (room: Pick<BoardRoom, "cleaning_status" | "cleaned_by" | "room_log_id" | "from_typed_log">) =>
  !room.cleaned_by && !room.room_log_id && !room.from_typed_log &&
  room.cleaning_status !== "IN_PROGRESS" && room.cleaning_status !== "INSPECTION";

export interface WorkerLoad {
  id: string;
  name: string;
  rooms: number;
  planned_minutes: number;
  finished: number;
  /** True when the server says they hold no live shift: their rooms are open to anyone. */
  off_shift: boolean;
}

/**
 * Per cleaner: rooms assigned, the ideal minutes they add up to, and how many
 * are finished. Answers "Ada has 6 rooms = 3h of work on an 8h shift" at a
 * glance -- the question behind the feature. Staff on shift with nothing
 * assigned are listed too (0 rooms), so the manager sees who is free.
 */
export function loadByWorker(floors: BoardFloor[], staff: { id: string; name: string }[] = []): WorkerLoad[] {
  const byId = new Map<string, WorkerLoad>();
  for (const s of staff) byId.set(s.id, { id: s.id, name: s.name, rooms: 0, planned_minutes: 0, finished: 0, off_shift: false });
  for (const room of floors.flatMap((f) => f.rooms)) {
    const who = room.assigned_to;
    if (!who || room.carried_over_from) continue;
    const load = byId.get(who.id) ?? { id: who.id, name: who.name, rooms: 0, planned_minutes: 0, finished: 0, off_shift: false };
    load.rooms += 1;
    load.planned_minutes += idealOf(room);
    if (isFinished(room)) load.finished += 1;
    if (room.assignee_on_shift === false) load.off_shift = true;
    byId.set(who.id, load);
  }
  return [...byId.values()].sort((a, b) => b.planned_minutes - a.planned_minutes || a.name.localeCompare(b.name));
}

export type RoomFilter = "all" | "UNCLEAN" | "IN_PROGRESS" | "INSPECTION" | "CLEAN" | "unassigned";
export const ROOM_FILTERS: RoomFilter[] = ["all", "UNCLEAN", "IN_PROGRESS", "INSPECTION", "CLEAN", "unassigned"];

export function matchesFilter(room: BoardRoom, filter: RoomFilter): boolean {
  if (filter === "all") return true;
  // "Unassigned" means work nobody has been given yet -- a finished room
  // needs no one, so it is not listed as a gap.
  if (filter === "unassigned") return !room.assigned_to && isAssignable(room);
  return room.cleaning_status === filter;
}

/** Whole minutes since a start time; for the live timer. */
export function elapsedMinutes(startedAt: string | null, now: number = Date.now()): number | null {
  if (!startedAt) return null;
  const ms = now - Date.parse(startedAt);
  return Number.isFinite(ms) && ms >= 0 ? Math.floor(ms / 60000) : null;
}

/** "over" once the clock passes the ideal time: the timer turns amber, it never blocks anything. */
export const timeTone = (minutes: number, ideal: number): "ok" | "over" => (minutes > ideal ? "over" : "ok");

/**
 * Earned time beside clock time (owner, 2026-12-15). Null when the API sent
 * nothing (older build) or nothing was earned on a record with no rooms --
 * an empty cell, never a fake "0h".
 */
export function earnedOf(r: { earned_minutes?: number; earned_break_minutes?: number; rooms_finished?: number }):
  { total: number; breakMinutes: number; rooms: number } | null {
  if (r.earned_minutes === undefined) return null;
  return { total: r.earned_minutes, breakMinutes: r.earned_break_minutes ?? 0, rooms: r.rooms_finished ?? 0 };
}

/** True when the room is reserved for a colleague who is on shift: only they may start it. */
export const isReservedForOther = (r: BoardRoom) => !!r.assigned_to && !r.assigned_to_me && r.assignee_on_shift !== false;

/** Mirrors the server's startRoom rules, so the web never offers a button certain to be refused. */
export function workerActions(r: BoardRoom): { start: boolean; finish: boolean; undo: boolean } {
  const cleaning = r.mine && r.cleaning_status === "IN_PROGRESS";
  const start = r.cleaning_status === "UNCLEAN" && !r.cleaned_by && !r.room_log_id && !r.from_typed_log && !isReservedForOther(r);
  return { start, finish: cleaning, undo: cleaning };
}

export interface WorkerBoard {
  /** Cleaning now, sent back to me, or given to me and not finished. */
  mine: BoardRoom[];
  /** Nobody's yet: anyone on shift may start. Departures first. */
  open: BoardRoom[];
  /** Given to a colleague on shift: shown locked, with their name. */
  reserved: BoardRoom[];
  /** Everything else (finished, waiting for inspection, DND, out of order). */
  done: BoardRoom[];
}

const OCC_RANK: Record<string, number> = { DEPARTURE: 0, DEPARTURE_ARRIVAL: 0, STAYOVER: 1 };

/**
 * The worker's board order (owner, 2026-12-15): my rooms -> open -> others'
 * (locked) -> done. Pure and stable: rooms keep the server's order inside a
 * group, so a poll never makes a tile jump under the cursor.
 */
export function orderWorkerBoard(floors: BoardFloor[]): WorkerBoard {
  const out: WorkerBoard = { mine: [], open: [], reserved: [], done: [] };
  for (const room of floors.flatMap((f) => f.rooms)) {
    const cleaningMine = room.mine && room.cleaning_status === "IN_PROGRESS";
    const sentBack = !!room.rework_assignment_id || (room.mine && room.cleaning_status === "UNCLEAN");
    const givenToMe = !!room.assigned_to_me && room.cleaning_status === "UNCLEAN" && !room.cleaned_by;
    if (cleaningMine || sentBack || givenToMe) out.mine.push(room);
    else if (room.cleaning_status === "UNCLEAN" && !room.cleaned_by && isReservedForOther(room)) out.reserved.push(room);
    else if (room.cleaning_status === "UNCLEAN" && !room.cleaned_by) out.open.push(room);
    else out.done.push(room);
  }
  const rank = (r: BoardRoom) => (r.occupancy ? OCC_RANK[r.occupancy] ?? 2 : 2);
  out.open = out.open.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i).map((x) => x.r);
  return out;
}

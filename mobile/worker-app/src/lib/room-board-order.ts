import type { Board, BoardRoom, RoomOccupancy } from '@/types/api';

/**
 * Board order for a housekeeper (ROOM_BOARD_PLAN step 4, owner 2026-12-13):
 *   1. rooms I am cleaning right now (mine && IN_PROGRESS), and rooms a
 *      checker sent back to me (mine && UNCLEAN -- see isSentBackToMe);
 *   2. rooms that still need cleaning -- departures (DEPARTURE,
 *      DEPARTURE_ARRIVAL) before stayovers, then any other UNCLEAN room;
 *   3. everything else, still grouped by floor, in the server's floor order.
 *
 * Pure on purpose: the screen polls, and a re-sort that depended on render
 * state would make tiles jump under a thumb mid-tap. Rooms keep their
 * server order within each bucket, so the result is stable across polls.
 */

export interface OrderedBoard {
  mine: BoardRoom[];
  toClean: (BoardRoom & { floor: string })[];
  /** Given to a colleague who is on shift (owner, 2026-12-15): locked for me. */
  reserved: BoardRoom[];
  floors: { id: string; name: string; rooms: BoardRoom[] }[];
}

const CLEAN_PRIORITY: Partial<Record<RoomOccupancy, number>> = {
  DEPARTURE: 0,
  DEPARTURE_ARRIVAL: 0,
  STAYOVER: 1,
};

/**
 * Reserved for a colleague (owner, 2026-12-15, "assigned = reserved"): only
 * they may Start it, and only while they hold a live shift -- the server
 * sends assignee_on_shift=false once they are cancelled, absent or checked
 * out, and the room is then open to anyone again (no stuck rooms).
 */
export function isReservedForOther(r: BoardRoom): boolean {
  return !!r.assigned_to && !r.assigned_to_me && r.assignee_on_shift !== false;
}

/** Given to me by the manager and not started by anyone yet. */
export function isGivenToMe(r: BoardRoom): boolean {
  return !!r.assigned_to_me && r.cleaning_status === 'UNCLEAN' && !r.cleaned_by;
}

export function isMineInProgress(r: BoardRoom): boolean {
  return r.mine && r.cleaning_status === 'IN_PROGRESS';
}

/**
 * A room a checker sent back (ROOM_BOARD_PLAN step 5, 2026-12-13): the server
 * moves it INSPECTION -> UNCLEAN and KEEPS cleaned_by (inspection-link.ts), so
 * no colleague can claim it. It is redone through the rework task, not with
 * Start -- Start on it is refused with 409. It belongs with "my rooms", not
 * in "to clean", where it would look like anyone's room to take.
 */
export function isSentBackToMe(r: BoardRoom): boolean {
  // The server's own word first (2026-12-14): it names my open rework task
  // for the room. Owner report the same day -- "nowhere in the room tab is
  // the worker able to see that rework is required": a room sent back
  // through the old room picker never leaves INSPECTION on the board, so
  // the status test alone missed it.
  if (r.rework_assignment_id) return true;
  return r.mine && r.cleaning_status === 'UNCLEAN';
}

export function orderBoard(board: Pick<Board, 'floors'>): OrderedBoard {
  const mine: BoardRoom[] = [];
  const reserved: BoardRoom[] = [];
  const toClean: (BoardRoom & { floor: string; _i: number })[] = [];
  const floors: OrderedBoard['floors'] = [];
  let i = 0;
  for (const floor of board.floors) {
    const rest: BoardRoom[] = [];
    for (const room of floor.rooms) {
      if (isMineInProgress(room) || isSentBackToMe(room) || isGivenToMe(room)) mine.push(room);
      else if (room.cleaning_status === 'UNCLEAN' && !room.cleaned_by && isReservedForOther(room)) reserved.push(room);
      else if (room.cleaning_status === 'UNCLEAN') toClean.push({ ...room, floor: floor.name, _i: i++ });
      else rest.push(room);
    }
    if (rest.length > 0) floors.push({ id: floor.id, name: floor.name, rooms: rest });
  }
  const rank = (r: BoardRoom) => (r.occupancy ? CLEAN_PRIORITY[r.occupancy] ?? 2 : 2);
  toClean.sort((a, b) => rank(a) - rank(b) || a._i - b._i);
  return { mine, toClean: toClean.map(({ _i, ...r }) => r), reserved, floors };
}

/** The work a room's occupancy implies. null when occupancy says nothing to do or is unknown. */
export type ImpliedTask = 'full' | 'light';
export function impliedTask(occupancy: RoomOccupancy | null): ImpliedTask | null {
  if (occupancy === 'DEPARTURE' || occupancy === 'DEPARTURE_ARRIVAL') return 'full';
  if (occupancy === 'STAYOVER') return 'light';
  return null;
}

/**
 * Which actions a worker may take, mirroring the server's rules in
 * housekeeping/service.ts so the screen never offers a button that is
 * certain to be refused. The server still decides; this is only display.
 */
export function allowedActions(r: BoardRoom): { start: boolean; cancel: boolean; finish: boolean; dnd: boolean; sentBack: boolean; reserved: boolean } {
  // !cleaned_by already excludes a sent-back room (the server keeps the
  // cleaner on it); `sentBack` makes the screen say why there is no Start.
  const sentBack = isSentBackToMe(r);
  // Never Start/DND beside the rework panel (review 2026-12-14).
  // A colleague's reserved room: the server refuses Start (and DND is a
  // manager's call on someone else's room), so offer neither.
  const reserved = isReservedForOther(r);
  const unclaimedUnclean = r.cleaning_status === 'UNCLEAN' && !r.cleaned_by && !sentBack && !reserved;
  return {
    reserved,
    sentBack,
    start: unclaimedUnclean,
    cancel: isMineInProgress(r),
    finish: isMineInProgress(r),
    dnd: unclaimedUnclean,
  };
}

/** Find a room anywhere on the board by HotelRoom id. */
export function findRoom(board: Pick<Board, 'floors'> | undefined, roomId: string): { room: BoardRoom; floor: string } | null {
  for (const f of board?.floors ?? []) {
    const room = f.rooms.find((r) => r.room_id === roomId);
    if (room) return { room, floor: f.name };
  }
  return null;
}

/**
 * Whole minutes from Start to Finish, or null when either end is missing (a
 * room typed in the old flow has no start). Owner, 2026-12-14: "record and
 * show the time taken by the worker to complete the room". The server
 * already records both ends on the room's day row, so this needs no new
 * field. Never below 1: a room finished within the minute still took time.
 */
export function cleaningMinutes(room: { cleaning_started_at: string | null; cleaning_finished_at: string | null }): number | null {
  if (!room.cleaning_started_at || !room.cleaning_finished_at) return null;
  const ms = Date.parse(room.cleaning_finished_at) - Date.parse(room.cleaning_started_at);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.max(1, Math.round(ms / 60000));
}

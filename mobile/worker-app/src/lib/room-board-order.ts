import type { Board, BoardRoom, RoomOccupancy } from '@/types/api';

/**
 * Board order for a housekeeper (ROOM_BOARD_PLAN step 4, owner 2026-12-13):
 *   1. rooms I am cleaning right now (mine && IN_PROGRESS);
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
  floors: { id: string; name: string; rooms: BoardRoom[] }[];
}

const CLEAN_PRIORITY: Partial<Record<RoomOccupancy, number>> = {
  DEPARTURE: 0,
  DEPARTURE_ARRIVAL: 0,
  STAYOVER: 1,
};

export function isMineInProgress(r: BoardRoom): boolean {
  return r.mine && r.cleaning_status === 'IN_PROGRESS';
}

export function orderBoard(board: Pick<Board, 'floors'>): OrderedBoard {
  const mine: BoardRoom[] = [];
  const toClean: (BoardRoom & { floor: string; _i: number })[] = [];
  const floors: OrderedBoard['floors'] = [];
  let i = 0;
  for (const floor of board.floors) {
    const rest: BoardRoom[] = [];
    for (const room of floor.rooms) {
      if (isMineInProgress(room)) mine.push(room);
      else if (room.cleaning_status === 'UNCLEAN') toClean.push({ ...room, floor: floor.name, _i: i++ });
      else rest.push(room);
    }
    if (rest.length > 0) floors.push({ id: floor.id, name: floor.name, rooms: rest });
  }
  const rank = (r: BoardRoom) => (r.occupancy ? CLEAN_PRIORITY[r.occupancy] ?? 2 : 2);
  toClean.sort((a, b) => rank(a) - rank(b) || a._i - b._i);
  return { mine, toClean: toClean.map(({ _i, ...r }) => r), floors };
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
export function allowedActions(r: BoardRoom): { start: boolean; cancel: boolean; finish: boolean; dnd: boolean } {
  const unclaimedUnclean = r.cleaning_status === 'UNCLEAN' && !r.cleaned_by;
  return {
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

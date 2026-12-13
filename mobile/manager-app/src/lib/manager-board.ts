import type { BoardRoom, RoomCleaningStatus } from '@hotel-crm/mobile-shared';

/**
 * The manager's room board as tiles (owner, 2026-12-14: "the room board tab
 * in the admin panel should look like the actual room board in the worker
 * and checker apps"). Same colour per status as worker-app's
 * lib/room-board-style.ts, so a room is the same colour on every phone.
 */
export type TileTone = 'danger' | 'warning' | 'primary' | 'success' | 'neutral' | 'unknown';

export function tileTone(status: RoomCleaningStatus | null): TileTone {
  switch (status) {
    case 'UNCLEAN':
      return 'danger';
    case 'IN_PROGRESS':
      return 'warning';
    case 'INSPECTION':
      return 'primary';
    case 'CLEAN':
      return 'success';
    case null:
      return 'unknown';
    default:
      return 'neutral';
  }
}

/** Whole minutes from Start to Finish; twin of worker-app's cleaningMinutes. */
export function cleaningMinutes(room: Pick<BoardRoom, 'cleaning_started_at' | 'cleaning_finished_at'>): number | null {
  if (!room.cleaning_started_at || !room.cleaning_finished_at) return null;
  const ms = Date.parse(room.cleaning_finished_at) - Date.parse(room.cleaning_started_at);
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.max(1, Math.round(ms / 60000));
}

/** Counts across the whole hotel for the summary chips above the floors. */
export function boardTotals(floors: { rooms: Pick<BoardRoom, 'cleaning_status'>[] }[]) {
  const all = floors.flatMap((f) => f.rooms);
  const count = (s: RoomCleaningStatus) => all.filter((r) => r.cleaning_status === s).length;
  return {
    total: all.length,
    unclean: count('UNCLEAN'),
    inProgress: count('IN_PROGRESS'),
    inspection: count('INSPECTION'),
    clean: count('CLEAN'),
  };
}

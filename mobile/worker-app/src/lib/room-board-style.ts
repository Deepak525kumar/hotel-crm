import type { RoomCleaningStatus } from '@/types/api';

/** Theme slots a tile is painted with, per cleaning status. */
export type TileTone = 'danger' | 'warning' | 'primary' | 'success' | 'neutral' | 'unknown';

export function statusTone(status: RoomCleaningStatus | null): TileTone {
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
      // DND, out of order/service, no service: nothing for a cleaner to do.
      return 'neutral';
  }
}

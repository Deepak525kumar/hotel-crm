import { BoardGate } from '@/components/BoardGate';
import { RoomBoard } from '@/components/RoomBoard';
import TypedRoomsScreen from '@/components/TypedRoomsScreen';
import { useRoomBoard } from '@/hooks/use-room-board';

/**
 * Rooms tab (ROOM_BOARD_PLAN step 4). Which screen is decided in one place,
 * lib/board-mode.ts: the board; "check in first"; a spinner or retry; and the
 * typed room log only when the ROOM_BOARD switch is off or the worker's hotel
 * has no room list yet. It used to fall back to the typed log whenever the
 * board was not showable, so it swapped screens mid-shift (2026-12-14).
 */
export default function RoomsTab() {
  const rb = useRoomBoard();
  if (rb.mode === 'board' && rb.board) return <RoomBoard board={rb.board} onRefresh={rb.refresh} />;
  if (rb.mode === 'off' || rb.mode === 'typed') return <TypedRoomsScreen />;
  return <BoardGate mode={rb.mode === 'board' ? 'loading' : rb.mode} onRetry={rb.retry} />;
}

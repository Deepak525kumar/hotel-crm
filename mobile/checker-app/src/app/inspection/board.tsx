import { BoardGate } from '@/components/BoardGate';
import { InspectionBoard } from '@/components/InspectionBoard';
import { useInspectionBoard } from '@/hooks/use-inspection-board';
import SelectRoomScreen from '@/app/inspection/select-room';

/**
 * Start checking's target (ROOM_BOARD_PLAN step 5). With the ROOM_BOARD
 * switch on it is always the board, which says so when nothing is waiting.
 * It used to fall back to the old room picker whenever no room was waiting,
 * so it flipped every time a room was finished or checked (owner report
 * 2026-12-14). The old picker is what the switch turned off returns to, and
 * is still reachable from the board's "not on this list" link.
 */
export default function InspectionStartScreen() {
  const ib = useInspectionBoard();
  if (ib.mode === 'board' && ib.board) return <InspectionBoard board={ib.board} onRefresh={ib.refresh} />;
  if (ib.mode === 'off' || ib.mode === 'typed') return <SelectRoomScreen />;
  return <BoardGate mode={ib.mode === 'board' ? 'loading' : ib.mode} onRetry={ib.retry} />;
}

import {
  boardInspectionFields,
  boardInspectionProblem,
  criteriaFromTicks,
  findRoomDay,
  isBoardCheckable,
  orderInspectionBoard,
  scoreVerdict,
  tickScore,
} from '@/lib/board-inspection';
import { INSPECTION_CHECKLIST_ITEMS } from '@/lib/inspection-checklist';
import type { BoardRoom } from '@/types/api';

function room(number: string, over: Partial<BoardRoom> = {}): BoardRoom {
  return {
    room_id: `r-${number}`, room_day_id: `d-${number}`, number, kind: 'ROOM', occupancy: 'DEPARTURE',
    cleaning_status: 'INSPECTION', from_typed_log: false, cleaned_by: { id: 'w1', name: 'Mila Brandt' },
    cleaning_started_at: null, cleaning_finished_at: null, room_log_id: `l-${number}`, mine: false, note: null, ...over,
  };
}
const counts = { departures: 0, stayovers: 0, arrivals: 0, unclean: 0, inspection: 0, not_set: 0 };

describe('score rule (owner 2026-12-13): round(100 x ticked / shown)', () => {
  it('counts every shown item, unticked as 0', () => {
    expect(tickScore({})).toBe(0);
    expect(tickScore({ dust: true, bathroom: true, floor: true })).toBe(38); // 3/8 = 37.5
    expect(tickScore(Object.fromEntries(INSPECTION_CHECKLIST_ITEMS.map((i) => [i, true])))).toBe(100);
    expect(tickScore({ dust: true, bathroom: false }, ['dust', 'bathroom', 'floor'])).toBe(33);
  });
  it('labels with the server cuts (>=70 PASSED, >=40 NEEDS_REWORK)', () => {
    expect(scoreVerdict(70)).toBe('PASSED');
    expect(scoreVerdict(69)).toBe('NEEDS_REWORK');
    expect(scoreVerdict(40)).toBe('NEEDS_REWORK');
    expect(scoreVerdict(39)).toBe('FAILED');
  });
  it('sends every shown item as exactly 0 or 100', () => {
    const c = criteriaFromTicks({ dust: true, mirror: false });
    expect(Object.keys(c)).toEqual([...INSPECTION_CHECKLIST_ITEMS]);
    expect(new Set(Object.values(c))).toEqual(new Set([0, 100]));
    expect(c.dust).toBe(100);
    expect(c.mirror).toBe(0);
  });
});

describe('boardInspectionFields', () => {
  it('Mark clean: room_day_id, criteria_scores, outcome, and nothing the server would ignore', () => {
    const f = boardInspectionFields({ roomDayId: 'd-214', ticks: { dust: true }, outcome: 'complete', comment: '  ' });
    expect(f.map(([k]) => k)).toEqual(['room_day_id', 'criteria_scores', 'outcome']);
    expect(f[0][1]).toBe('d-214');
    expect(JSON.parse(f[1][1])).toEqual(criteriaFromTicks({ dust: true }));
    expect(f[2][1]).toBe('complete');
  });
  it('Send back: the comment goes as comment AND rework_notes; still no score/worker/assignment/room', () => {
    const f = boardInspectionFields({ roomDayId: 'd-1', ticks: {}, outcome: 'rework', comment: ' Spiegel streifig ' });
    expect(f.map(([k]) => k)).toEqual(['room_day_id', 'criteria_scores', 'outcome', 'comment', 'rework_notes']);
    expect(Object.fromEntries(f).rework_notes).toBe('Spiegel streifig');
    for (const banned of ['score', 'worker_id', 'assignment_id', 'room_number', 'room_log_id']) {
      expect(f.map(([k]) => k)).not.toContain(banned);
    }
  });
});

describe('boardInspectionProblem', () => {
  it('needs a photo for either button, and notes to send back', () => {
    expect(boardInspectionProblem({ outcome: 'complete', photoCount: 0, comment: 'x' })).toBe('NO_PHOTO');
    expect(boardInspectionProblem({ outcome: 'rework', photoCount: 1, comment: ' ' })).toBe('NO_NOTES');
    expect(boardInspectionProblem({ outcome: 'complete', photoCount: 1, comment: '' })).toBeNull();
    expect(boardInspectionProblem({ outcome: 'rework', photoCount: 6, comment: 'Bad' })).toBeNull();
  });
});

describe('board order and lookup', () => {
  const board = {
    floors: [
      { id: 'f1', name: '1. OG', counts, rooms: [
        room('101', { cleaning_finished_at: '2026-12-13T09:30:00Z' }),
        room('102', { cleaning_finished_at: '2026-12-13T08:10:00Z' }),
        room('103', { cleaning_finished_at: null }),
        room('104', { cleaning_status: 'CLEAN' }),
      ] },
      { id: 'f2', name: '2. OG', counts, rooms: [room('201', { cleaning_status: 'UNCLEAN' })] },
    ],
  };
  it('oldest finished first, unknown last, empty floors dropped', () => {
    const o = orderInspectionBoard(board);
    expect(o.map((f) => f.name)).toEqual(['1. OG']);
    expect(o[0].rooms.map((r) => r.number)).toEqual(['102', '101', '103']);
  });
  it('finds a room by RoomDay id', () => {
    expect(findRoomDay(board, 'd-102')?.room.number).toBe('102');
    expect(findRoomDay(board, 'nope')).toBeNull();
  });
  it('typed-log and RoomDay-less rooms are not checkable by room_day_id', () => {
    expect(isBoardCheckable(room('1'))).toBe(true);
    expect(isBoardCheckable(room('2', { room_day_id: null }))).toBe(false);
    expect(isBoardCheckable(room('3', { from_typed_log: true }))).toBe(false);
  });
});

import { allowedActions, findRoom, impliedTask, orderBoard } from '@/lib/room-board-order';
import type { BoardRoom } from '@/types/api';

function room(number: string, over: Partial<BoardRoom> = {}): BoardRoom {
  return {
    room_id: `r-${number}`,
    room_day_id: null,
    number,
    kind: 'ROOM',
    occupancy: null,
    cleaning_status: null,
    from_typed_log: false,
    cleaned_by: null,
    cleaning_started_at: null,
    cleaning_finished_at: null,
    room_log_id: null,
    mine: false,
    note: null,
    ...over,
  };
}
const counts = { departures: 0, stayovers: 0, arrivals: 0, unclean: 0, inspection: 0, not_set: 0 };

describe('orderBoard', () => {
  const board = {
    floors: [
      {
        id: 'f1', name: '1. OG', counts,
        rooms: [
          room('101', { occupancy: 'STAYOVER', cleaning_status: 'UNCLEAN' }),
          room('102', { occupancy: 'DEPARTURE', cleaning_status: 'UNCLEAN' }),
          room('103', { cleaning_status: 'CLEAN' }),
          room('104', { occupancy: 'DEPARTURE', cleaning_status: 'IN_PROGRESS', mine: true, cleaned_by: { id: 'w1', name: 'Mila Brandt' } }),
        ],
      },
      {
        id: 'f2', name: '2. OG', counts,
        rooms: [
          room('201', { occupancy: 'DEPARTURE_ARRIVAL', cleaning_status: 'UNCLEAN' }),
          room('202', { cleaning_status: 'IN_PROGRESS', cleaned_by: { id: 'w2', name: 'Jonas Keller' } }),
          room('203', { occupancy: 'OCCUPIED', cleaning_status: 'UNCLEAN' }),
          room('204', { cleaning_status: 'INSPECTION', mine: true }),
        ],
      },
      { id: 'f3', name: '3. OG', counts, rooms: [room('301', { cleaning_status: 'UNCLEAN', occupancy: 'STAYOVER' })] },
    ],
  };
  const o = orderBoard(board);

  it('puts the rooms I am cleaning first', () => {
    expect(o.mine.map((r) => r.number)).toEqual(['104']);
  });

  it('orders rooms to clean departures first, then stayovers, then others, stable within a rank', () => {
    expect(o.toClean.map((r) => r.number)).toEqual(['102', '201', '101', '301', '203']);
    expect(o.toClean[0]!.floor).toBe('1. OG');
  });

  it('keeps the rest grouped by floor and drops floors left empty', () => {
    expect(o.floors.map((f) => [f.name, f.rooms.map((r) => r.number)])).toEqual([
      ['1. OG', ['103']],
      ['2. OG', ['202', '204']],
    ]);
  });

  it('places every room exactly once', () => {
    const n = o.mine.length + o.toClean.length + o.floors.reduce((s, f) => s + f.rooms.length, 0);
    expect(n).toBe(9);
  });

  it('handles an empty board', () => {
    expect(orderBoard({ floors: [] })).toEqual({ mine: [], toClean: [], reserved: [], floors: [] });
  });

  it('finds a room by id with its floor', () => {
    expect(findRoom(board, 'r-202')).toMatchObject({ floor: '2. OG', room: { number: '202' } });
    expect(findRoom(board, 'nope')).toBeNull();
    expect(findRoom(undefined, 'r-202')).toBeNull();
  });
});

describe('impliedTask', () => {
  it('maps occupancy to the implied clean', () => {
    expect(impliedTask('DEPARTURE')).toBe('full');
    expect(impliedTask('DEPARTURE_ARRIVAL')).toBe('full');
    expect(impliedTask('STAYOVER')).toBe('light');
    expect(impliedTask('VACANT')).toBeNull();
    expect(impliedTask(null)).toBeNull();
  });
});

describe('allowedActions', () => {
  it('offers Start and DND only on an unclaimed room that needs cleaning', () => {
    expect(allowedActions(room('1', { cleaning_status: 'UNCLEAN' }))).toEqual({ start: true, cancel: false, finish: false, dnd: true, sentBack: false, reserved: false });
  });
  it('offers Cancel and Finish only on my room in progress', () => {
    expect(allowedActions(room('1', { cleaning_status: 'IN_PROGRESS', mine: true, cleaned_by: { id: 'w', name: 'Mila Brandt' } })))
      .toEqual({ start: false, cancel: true, finish: true, dnd: false, sentBack: false, reserved: false });
  });
  it('offers nothing on someone else’s room, a finished room or an unknown one', () => {
    const none = { start: false, cancel: false, finish: false, dnd: false, sentBack: false, reserved: false };
    expect(allowedActions(room('1', { cleaning_status: 'IN_PROGRESS', cleaned_by: { id: 'w2', name: 'Jonas Keller' } }))).toEqual(none);
    expect(allowedActions(room('1', { cleaning_status: 'INSPECTION', mine: true }))).toEqual(none);
    expect(allowedActions(room('1'))).toEqual(none);
  });
});

describe('room sent back by a checker (mine && UNCLEAN)', () => {
  const sentBack = room('305', { occupancy: 'DEPARTURE', cleaning_status: 'UNCLEAN', mine: true, cleaned_by: { id: 'w1', name: 'Mila Brandt' } });

  it('offers no Start or DND -- the server answers 409 -- and says it was sent back', () => {
    expect(allowedActions(sentBack)).toEqual({ start: false, cancel: false, finish: false, dnd: false, sentBack: true, reserved: false });
  });

  it('sorts with my rooms, not with the rooms anyone may take', () => {
    const o = orderBoard({ floors: [{ id: 'f3', name: '3. OG', counts, rooms: [room('301', { cleaning_status: 'UNCLEAN' }), sentBack] }] });
    expect(o.mine.map((r) => r.number)).toEqual(['305']);
    expect(o.toClean.map((r) => r.number)).toEqual(['301']);
  });

  it('an unclaimed unclean room is still startable and not sent back', () => {
    expect(allowedActions(room('306', { cleaning_status: 'UNCLEAN' }))).toMatchObject({ start: true, sentBack: false });
  });
});

describe('cleaningMinutes (owner 2026-12-14: show the time taken)', () => {
  const { cleaningMinutes } = jest.requireActual('@/lib/room-board-order') as typeof import('@/lib/room-board-order');
  it('is whole minutes from start to finish', () => {
    expect(cleaningMinutes({ cleaning_started_at: '2026-12-14T09:05:00Z', cleaning_finished_at: '2026-12-14T09:29:20Z' })).toBe(24);
  });
  it('is never below one minute', () => {
    expect(cleaningMinutes({ cleaning_started_at: '2026-12-14T09:05:00Z', cleaning_finished_at: '2026-12-14T09:05:10Z' })).toBe(1);
  });
  it('is null without both ends (a typed room has no start)', () => {
    expect(cleaningMinutes({ cleaning_started_at: null, cleaning_finished_at: '2026-12-14T09:05:00Z' })).toBeNull();
    expect(cleaningMinutes({ cleaning_started_at: '2026-12-14T09:05:00Z', cleaning_finished_at: null })).toBeNull();
  });
});

describe('isSentBackToMe (owner report 2026-12-14)', () => {
  const { isSentBackToMe } = jest.requireActual('@/lib/room-board-order') as typeof import('@/lib/room-board-order');
  it('trusts the server rework id whatever the status', () => {
    expect(isSentBackToMe(room('1', { cleaning_status: 'INSPECTION', rework_assignment_id: 'rw' }))).toBe(true);
  });
  it('still reads mine + UNCLEAN as sent back on an older server', () => {
    expect(isSentBackToMe(room('1', { cleaning_status: 'UNCLEAN', mine: true }))).toBe(true);
    expect(isSentBackToMe(room('1', { cleaning_status: 'UNCLEAN', mine: false }))).toBe(false);
  });
});

describe('allowedActions on a sent-back room (review 2026-12-14)', () => {
  const { allowedActions } = jest.requireActual('@/lib/room-board-order') as typeof import('@/lib/room-board-order');
  it('never offers Start or DND beside the rework panel, even with no cleaner on the row', () => {
    const a = allowedActions(room('1', { cleaning_status: 'UNCLEAN', cleaned_by: null, rework_assignment_id: 'rw' }));
    expect(a).toMatchObject({ sentBack: true, start: false, dnd: false });
  });
});

// Room assignment (owner, 2026-12-15): "assigned = reserved". Fictional names.
describe('assigned rooms', () => {
  const BEN = { id: 'b', name: 'Ben Beispiel' };
  it('a room given to me is in My rooms before I start it', () => {
    const b = orderBoard({ floors: [{ id: 'f', name: '1', counts: {} as never, rooms: [room('101', { cleaning_status: 'UNCLEAN', assigned_to: { id: 'me', name: 'Ada' }, assigned_to_me: true, assignee_on_shift: true })] }] });
    expect(b.mine.map((r) => r.number)).toEqual(['101']);
    expect(b.toClean).toEqual([]);
  });

  it("a colleague's room is locked: its own group, no Start, no DND", () => {
    const r = room('102', { cleaning_status: 'UNCLEAN', assigned_to: BEN, assignee_on_shift: true });
    const b = orderBoard({ floors: [{ id: 'f', name: '1', counts: {} as never, rooms: [r] }] });
    expect(b.reserved.map((x) => x.number)).toEqual(['102']);
    expect(b.toClean).toEqual([]);
    expect(allowedActions(r)).toMatchObject({ start: false, dnd: false, reserved: true });
  });

  it('once the colleague is off shift the room is open to me again (no stuck rooms)', () => {
    const r = room('103', { cleaning_status: 'UNCLEAN', assigned_to: BEN, assignee_on_shift: false });
    const b = orderBoard({ floors: [{ id: 'f', name: '1', counts: {} as never, rooms: [r] }] });
    expect(b.toClean.map((x) => x.number)).toEqual(['103']);
    expect(allowedActions(r)).toMatchObject({ start: true, reserved: false });
  });
});

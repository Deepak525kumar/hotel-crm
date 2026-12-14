import { boardMode } from '@/lib/board-mode';

const on = { room_board: true };
const rooms = { hotel: { id: 'h' }, floors: [{ rooms: [{}] }] };
const base = { features: on, featuresError: undefined, board: rooms, boardError: undefined, boardErrorStatus: 0, typedWhenNoRooms: true };

describe('boardMode (owner report 2026-12-14: board flipped back to the old screen)', () => {
  it('shows the board for a checked-in worker at a hotel with rooms', () => {
    expect(boardMode(base)).toBe('board');
  });
  it('asks to check in, never the old screen, when no hotel is open', () => {
    expect(boardMode({ ...base, board: { hotel: null, floors: [] } })).toBe('checkin');
  });
  it('a failed first load is a retry, not the old screen', () => {
    expect(boardMode({ ...base, board: undefined, boardError: new Error('net') })).toBe('failed');
    expect(boardMode({ ...base, features: undefined, featuresError: new Error('net') })).toBe('failed');
  });
  it('a 403 means not on site; a 401 is a failure, not "check in"', () => {
    expect(boardMode({ ...base, board: undefined, boardError: new Error('403'), boardErrorStatus: 403 })).toBe('checkin');
    expect(boardMode({ ...base, board: undefined, boardError: new Error('401'), boardErrorStatus: 401 })).toBe('failed');
  });
  it('switch off is the rollback to the old screen', () => {
    expect(boardMode({ ...base, features: { room_board: false } })).toBe('off');
  });
  it('keeps the typed log only for a hotel with no room list', () => {
    expect(boardMode({ ...base, board: { hotel: { id: 'h' }, floors: [] } })).toBe('typed');
    expect(boardMode({ ...base, typedWhenNoRooms: false, board: { hotel: { id: 'h' }, floors: [] } })).toBe('board');
  });
  it('waits instead of flashing a screen', () => {
    expect(boardMode({ ...base, features: undefined })).toBe('loading');
    expect(boardMode({ ...base, board: undefined })).toBe('loading');
  });
});

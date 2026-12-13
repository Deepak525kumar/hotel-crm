import { boardTotals, cleaningMinutes, tileTone } from '@/lib/manager-board';

describe('manager room board (owner 2026-12-14: same tiles as worker/checker)', () => {
  it('colours a room by status exactly as the worker board does', () => {
    expect(tileTone('UNCLEAN')).toBe('danger');
    expect(tileTone('IN_PROGRESS')).toBe('warning');
    expect(tileTone('INSPECTION')).toBe('primary');
    expect(tileTone('CLEAN')).toBe('success');
    expect(tileTone('DND')).toBe('neutral');
    expect(tileTone(null)).toBe('unknown');
  });
  it('shows the time taken in whole minutes, never below one', () => {
    expect(cleaningMinutes({ cleaning_started_at: '2026-12-14T09:00:00Z', cleaning_finished_at: '2026-12-14T09:31:00Z' })).toBe(31);
    expect(cleaningMinutes({ cleaning_started_at: '2026-12-14T09:00:00Z', cleaning_finished_at: '2026-12-14T09:00:05Z' })).toBe(1);
    expect(cleaningMinutes({ cleaning_started_at: null, cleaning_finished_at: '2026-12-14T09:00:00Z' })).toBeNull();
  });
  it('totals the hotel for the summary chips', () => {
    expect(
      boardTotals([
        { rooms: [{ cleaning_status: 'UNCLEAN' }, { cleaning_status: 'CLEAN' }] },
        { rooms: [{ cleaning_status: 'INSPECTION' }, { cleaning_status: null }] },
      ])
    ).toEqual({ total: 4, unclean: 1, inProgress: 0, inspection: 1, clean: 1 });
  });
});

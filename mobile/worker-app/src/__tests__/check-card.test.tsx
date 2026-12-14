import { fireEvent, render, screen } from '@testing-library/react-native';

import { CheckCard } from '@/components/CheckCard';
import '@/lib/i18n';
import type { QualityCheck } from '@/types/api';

// 2026-12-15, "improve the cards in the section": the shift screen's checks
// showed the raw enum and a hardcoded English "Rework completed".
const base = {
  id: 'c1', assignment_id: 'a1', day: '2026-12-15', assignment_status: null, room_number: '214', score: 88,
  status: 'PASSED', notes: null, criteria_scores: null, photo_count: 1, rework_required: false, rework_notes: null,
  rework_completed_at: null, created_at: '2026-12-15T09:05:00Z', worker: null, hotel: null,
  checked_by: { id: 'k', first_name: 'Cleo', last_name: 'Test' }, rework_assignment: null, rework_rounds: [],
} as unknown as QualityCheck;

describe('CheckCard', () => {
  it('room headline, score, checker and Berlin time; opens on press', async () => {
    const onPress = jest.fn();
    await render(<CheckCard check={base} onPress={onPress} />);
    expect(screen.getByText('Room 214')).toBeTruthy();
    expect(screen.getByText('88')).toBeTruthy();
    expect(screen.getByText(/Checked by Cleo · 0?10:05/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalled();
  });

  it('sent back: status from the catalogue, not the enum, plus the rework line', async () => {
    await render(<CheckCard check={{ ...base, status: 'NEEDS_REWORK', score: 50, rework_required: true } as QualityCheck} onPress={() => {}} />);
    expect(screen.queryByText('NEEDS_REWORK')).toBeNull();
    expect(screen.getByText(/rework/i, { exact: false })).toBeTruthy();
  });
});

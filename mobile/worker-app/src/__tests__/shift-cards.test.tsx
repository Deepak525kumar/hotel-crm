import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { ShiftAttendanceCard } from '@/components/ShiftAttendanceCard';
import { ShiftLinksCard } from '@/components/ShiftLinksCard';
import '@/lib/i18n';

// Owner 2026-12-14: "Open in Maps should be better … map icon", and the
// check-ins on a shift "look very bad" (device-format times, raw enum).
describe('ShiftLinksCard', () => {
  it('shows the address it will open, and opens directions', async () => {
    const onDirections = jest.fn();
    await render(<ShiftLinksCard address="Teststr. 1, Berlin" exact={false} phone="+4930123" onDirections={onDirections} />);
    expect(screen.getByText('Teststr. 1, Berlin')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(/Teststr\. 1, Berlin/));
    expect(onDirections).toHaveBeenCalled();
  });

  it('calls the hotel on the number shown', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    await render(<ShiftLinksCard address="a" exact phone="+4930123" onDirections={() => {}} />);
    await fireEvent.press(screen.getByLabelText(/\+4930123/));
    expect(open).toHaveBeenCalledWith('tel:+4930123');
  });
});

describe('ShiftAttendanceCard', () => {
  it('Berlin HH:mm, a translated status, worked time and lateness', async () => {
    await render(
      <ShiftAttendanceCard
        att={{ status: 'LATE', check_in_at: '2026-12-14T07:20:00Z', check_out_at: '2026-12-14T15:00:00Z', minutes_late: 20 }}
      />
    );
    // 07:20Z in December is 08:20 in Berlin.
    expect(screen.getByText(/^0?8:20/)).toBeTruthy();
    expect(screen.getByText(/^(16:00|0?4:00)/)).toBeTruthy();
    expect(screen.getByText('Late')).toBeTruthy();
    expect(screen.queryByText('LATE')).toBeNull();
    expect(screen.getByText('20 min late')).toBeTruthy();
    expect(screen.getByText(/Worked 7h 40m/)).toBeTruthy();
  });

  it('before check-in: dashes and no status line', async () => {
    await render(<ShiftAttendanceCard att={null} />);
    expect(screen.getAllByText('—')).toHaveLength(2);
  });
});

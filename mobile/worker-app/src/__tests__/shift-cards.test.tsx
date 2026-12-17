import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { ShiftAttendanceCard } from '@/components/ShiftAttendanceCard';
import { ShiftLinksCard } from '@/components/ShiftLinksCard';
import { ShiftInfoCard, shiftLength } from '@/components/ShiftInfoCard';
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

// 2026-12-15, "improve the checks on this shifts section": the action lives
// in the card, and only the one that applies is offered.
describe('ShiftAttendanceCard verification', () => {
  // 2026-12-16 parity pass: the web attendance page shows whether a manager
  // verified the shift; the app did not, so checked and unchecked looked alike.
  it('says Verified once a manager has verified the shift, and not before', async () => {
    const base = { status: 'PRESENT' as const, check_in_at: '2026-12-14T07:00:00Z', check_out_at: '2026-12-14T15:00:00Z' };
    const { rerender } = await render(<ShiftAttendanceCard att={{ ...base, is_verified: false }} />);
    expect(screen.queryByText('Verified ✓')).toBeNull();
    await rerender(<ShiftAttendanceCard att={{ ...base, is_verified: true }} />);
    expect(screen.getByText('Verified ✓')).toBeTruthy();
  });
});

describe('ShiftAttendanceCard action', () => {
  it('offers Check in, presses it, and blocks a second press while busy', async () => {
    const onPress = jest.fn();
    const { rerender } = await render(<ShiftAttendanceCard att={null} action={{ kind: 'checkIn', onPress }} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
    await rerender(<ShiftAttendanceCard att={null} action={{ kind: 'checkIn', onPress, busy: true }} />);
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('no button once the shift is finished', async () => {
    await render(<ShiftAttendanceCard att={{ status: 'PRESENT', check_in_at: '2026-12-14T07:00:00Z', check_out_at: '2026-12-14T15:00:00Z' }} action={null} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('ShiftInfoCard', () => {
  it('hotel headline, translated status, start/end and shift length; long address kept whole', async () => {
    const address = 'Sehr lange Hotelstraße 123, Hinterhof, Aufgang B, 10115 Berlin-Mitte';
    await render(<ShiftInfoCard status="CONFIRMED" hotelName="Hotel Test" address={address} day="2026-12-15" start="08:00" end="16:30" />);
    expect(screen.getByText('Hotel Test')).toBeTruthy();
    expect(screen.getByText(address)).toBeTruthy();
    expect(screen.queryByText('CONFIRMED')).toBeNull();
    expect(screen.getByText('08:00')).toBeTruthy();
    expect(screen.getByText('16:30')).toBeTruthy();
    expect(screen.getByText('8h 30m')).toBeTruthy();
  });

  it('shiftLength wraps overnight and refuses junk', () => {
    expect(shiftLength('22:00', '06:00')).toBe('8h');
    expect(shiftLength('x', '06:00')).toBeNull();
  });
});

// Earned time beside clock time (owner, 2026-12-15).
describe('ShiftAttendanceCard earned time', () => {
  const att = { status: 'PRESENT' as const, check_in_at: '2026-12-15T07:00:00Z', check_out_at: '2026-12-15T15:00:00Z' };
  it('shows earned time and rooms, and the break when one was added', async () => {
    await render(<ShiftAttendanceCard att={{ ...att, earned_minutes: 300, earned_break_minutes: 30, rooms_finished: 9 }} />);
    expect(screen.getByTestId('earned-time')).toBeTruthy();
    expect(screen.getByText(/Earned 5h 0m · rooms: 9/)).toBeTruthy();
    expect(screen.getByText('includes 30 min break')).toBeTruthy();
    // Clock time still shown, not replaced.
    expect(screen.getByText(/8h 0m/)).toBeTruthy();
  });
  it('hides it when no room was finished or the API sent none', async () => {
    await render(<ShiftAttendanceCard att={{ ...att, earned_minutes: 0, rooms_finished: 0 }} />);
    expect(screen.queryByTestId('earned-time')).toBeNull();
    await render(<ShiftAttendanceCard att={att} />);
    expect(screen.queryByTestId('earned-time')).toBeNull();
  });
});

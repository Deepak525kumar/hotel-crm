import { fireEvent, render, screen } from '@testing-library/react-native';

import { HotelDayList, PREVIEW_ROWS } from '@/components/home/HotelDayList';
import type { DayPerson, HotelDay } from '@/lib/dashboard';

/**
 * Owner report 2026-12-14: Home's Today/Tomorrow cards listed every name and
 * filled the screen. An open card now shows the people who need the manager
 * first and folds the rest behind "Show all"; Tomorrow starts closed.
 */
const person = (i: number, over: Partial<DayPerson> = {}): DayPerson => ({
  assignmentId: `as-${i}`,
  workerId: `w-${i}`,
  name: `Person ${i}`,
  phone: null,
  shiftStart: '07:00',
  shiftEnd: '15:00',
  state: 'in',
  noShow: false,
  checkInAt: null,
  late: false,
  attendanceId: null,
  verified: true,
  overdue: false,
  ...over,
});
const day = (people: DayPerson[]): HotelDay => ({
  hotelId: 'h',
  hotelName: 'Hotel Alder',
  people,
  counts: { scheduled: people.length, checkedIn: people.length, absent: 0, notYetIn: 0 },
});

describe('HotelDayList', () => {
  it('shows the absent person first and folds the rest behind Show all', async () => {
    const people = Array.from({ length: 9 }, (_, i) => person(i));
    people[8] = person(8, { state: 'absent' });
    await render(<HotelDayList days={[day(people)]} live />);
    expect(screen.getByText('Person 8')).toBeTruthy();
    expect(screen.queryByText(`Person ${PREVIEW_ROWS + 2}`)).toBeNull();
    await fireEvent.press(screen.getByText(/showAllCount|Show all/));
    expect(screen.getByText(`Person ${PREVIEW_ROWS + 2}`)).toBeTruthy();
  });

  it('starts tomorrow closed, even for a single hotel', async () => {
    await render(<HotelDayList days={[day([person(1)])]} live={false} />);
    expect(screen.queryByText('Person 1')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Hotel Alder'));
    expect(screen.getByText('Person 1')).toBeTruthy();
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HotelDayList, PREVIEW_ROWS } from "@/components/dashboard/HotelDayList";
import type { DayPerson, HotelDay } from "@/lib/dashboard";
import "@/lib/i18n";

// Mirror of the manager app's Home fix (owner report 2026-12-14): a full
// roster listed every name and pushed the rest of Home out of reach.
const person = (n: number, over: Partial<DayPerson> = {}): DayPerson => ({
  assignmentId: `a${n}`,
  workerId: `w${n}`,
  name: `Person ${n}`,
  phone: null,
  shiftStart: "08:00",
  shiftEnd: "16:00",
  state: "in",
  noShow: false,
  checkInAt: null,
  late: false,
  attendanceId: null,
  verified: true,
  overdue: false,
  ...over,
});

const hotel = (people: DayPerson[]): HotelDay => ({
  hotelId: "h1",
  hotelName: "Hotel Muster",
  people,
  counts: { scheduled: people.length, checkedIn: 0, absent: 0, notYetIn: 0 },
});

const names = () => screen.getAllByText(/^Person \d+$/).map((el) => el.textContent);

describe("HotelDayList (web Home)", () => {
  it("puts people who need the manager first: absent, overdue, not yet in, late", () => {
    const people = [
      person(1),
      person(2, { late: true }),
      person(3, { state: "notYetIn" }),
      person(4, { state: "notYetIn", overdue: true }),
      person(5, { state: "absent" }),
    ];
    render(<HotelDayList days={[hotel(people)]} day="2026-12-14" live />);
    expect(names().slice(0, 4)).toEqual(["Person 5", "Person 4", "Person 3", "Person 2"]);
  });

  it(`shows ${PREVIEW_ROWS} rows, then folds the rest behind Show all`, async () => {
    const people = Array.from({ length: 7 }, (_, i) => person(i + 1));
    render(<HotelDayList days={[hotel(people)]} day="2026-12-14" live />);
    expect(names()).toHaveLength(PREVIEW_ROWS);
    await userEvent.click(screen.getByRole("button", { name: /7/ }));
    expect(names()).toHaveLength(7);
  });

  it("keeps roster order for a day that has not started", () => {
    const people = [person(1), person(2, { state: "absent" })];
    render(<HotelDayList days={[hotel(people)]} day="2026-12-15" live={false} />);
    expect(names()).toEqual(["Person 1", "Person 2"]);
  });
});

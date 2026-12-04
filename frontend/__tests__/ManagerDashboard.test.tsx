import { render, screen, within } from "@testing-library/react";
import { ManagerToday } from "@/components/dashboard/ManagerToday";
import { ManagerActionRequired } from "@/components/dashboard/ManagerActionRequired";
import { ManagerOpenJobRequests } from "@/components/dashboard/ManagerOpenJobRequests";
import { useCalendarEntriesInRange } from "@/hooks/useAssignments";
import { useAttendance } from "@/hooks/useAttendance";
import { useAbsencesInRange } from "@/hooks/useCalendar";
import { useHotels } from "@/hooks/useHotels";
import { useAllPayslipRequests } from "@/hooks/usePayslipRequests";
import { useBroadcasts } from "@/hooks/useWorkRequests";
import { ApiError } from "@/lib/api";
import { buildTodayRows, totalTodayRows, upcomingOpenJobRequests } from "@/lib/dashboard";
import type { Attendance, CalendarEntryDto, WorkRequest } from "@/lib/types";
import useSWR from "swr";
import "@/lib/i18n";

/**
 * The staffing dashboard (owner redesign 2026-12-04). What matters here is
 * the arithmetic a manager acts on mid-shift, and that the day asked for is
 * Frankfurt's -- not the browser's, and not UTC's.
 */

jest.mock("@/hooks/useAssignments", () => ({ useCalendarEntriesInRange: jest.fn() }));
jest.mock("@/hooks/useAttendance", () => ({ useAttendance: jest.fn() }));
jest.mock("@/hooks/useCalendar", () => ({ useAbsencesInRange: jest.fn() }));
jest.mock("@/hooks/useHotels", () => ({ useHotels: jest.fn() }));
jest.mock("@/hooks/usePayslipRequests", () => ({ useAllPayslipRequests: jest.fn() }));
jest.mock("@/hooks/useWorkRequests", () => ({ useBroadcasts: jest.fn() }));
jest.mock("swr", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const m = <T,>(fn: T) => fn as unknown as jest.Mock;

const entry = (o: Partial<CalendarEntryDto>): CalendarEntryDto =>
  ({
    id: Math.random().toString(),
    assignment_id: Math.random().toString(),
    worker_id: "w",
    hotel_id: "h1",
    day: "2026-12-04",
    hotel: { id: "h1", name: "Adlon", city: "Berlin" },
    ...o,
  }) as CalendarEntryDto;

const att = (o: Partial<Attendance>): Attendance =>
  ({
    id: Math.random().toString(),
    assignment_id: Math.random().toString(),
    worker_id: "w",
    hotel_id: "h1",
    status: "PRESENT",
    is_verified: false,
    ...o,
  }) as Attendance;

const job = (o: Partial<WorkRequest>): WorkRequest =>
  ({
    id: Math.random().toString(),
    hotel_id: "h1",
    hotel: { id: "h1", name: "Adlon", city: "Berlin" },
    status: "OPEN",
    shift_date: "2026-12-05",
    shift_start_time: "08:00",
    shift_end_time: "16:00",
    workers_needed: 3,
    workers_confirmed: 1,
    ...o,
  }) as WorkRequest;

const ok = <T,>(data: T) => ({ data, isLoading: false, error: undefined });

beforeEach(() => {
  jest.clearAllMocks();
  m(useHotels).mockReturnValue({ hotels: [] });
  m(useAbsencesInRange).mockReturnValue(ok([]));
  m(useCalendarEntriesInRange).mockReturnValue(ok([]));
  m(useAttendance).mockReturnValue({ records: [], hasNext: false, isLoading: false, error: undefined });
  m(useAllPayslipRequests).mockReturnValue({ items: [], hasNext: false, isLoading: false, error: undefined });
  m(useBroadcasts).mockReturnValue({ broadcasts: [], hasNext: false, isLoading: false, error: undefined });
  m(useSWR).mockReturnValue(ok([]));
});

describe("Today band math", () => {
  it("counts scheduled, checked in, absent and a floored not-yet-in per hotel", () => {
    const noShow = entry({ assignment_status: "NO_SHOW" });
    const rows = buildTodayRows(
      [
        entry({}),
        entry({}),
        entry({}),
        noShow,
        entry({ assignment_status: "CANCELLED" }),
        entry({ hotel_id: "h2", hotel: { id: "h2", name: "Bristol", city: "Berlin" } }),
      ],
      [
        att({ status: "PRESENT" }),
        att({ status: "LATE" }),
        // Same assignment as the NO_SHOW placement: must count once, not twice.
        att({ status: "ABSENT", assignment_id: noShow.assignment_id }),
        att({ status: "EXPECTED" }),
        // Over-full hotel: more in than placed must not go negative.
        att({ hotel_id: "h2" }),
        att({ hotel_id: "h2" }),
      ],
    );
    expect(rows).toEqual([
      { hotelId: "h1", hotelName: "Adlon", scheduled: 4, checkedIn: 2, absent: 1, notYetIn: 1 },
      { hotelId: "h2", hotelName: "Bristol", scheduled: 1, checkedIn: 2, absent: 0, notYetIn: 0 },
    ]);
    expect(totalTodayRows(rows, true)).toEqual({ scheduled: 5, checkedIn: 4, absent: 1, notYetIn: 1 });
  });

  it("leaves scheduled and not-yet-in unknown when placements are unavailable", () => {
    const rows = buildTodayRows(null, [att({})], new Map([["h1", "Adlon"]]));
    expect(rows[0]).toMatchObject({ hotelName: "Adlon", scheduled: null, notYetIn: null, checkedIn: 1 });
    expect(totalTodayRows(rows, false)).toMatchObject({ scheduled: null, notYetIn: null });
  });

  it("asks every hook for the Berlin day, not the UTC one", () => {
    // 23:30 UTC on Dec 3 is already Dec 4 in Berlin -- the night-shift case.
    jest.useFakeTimers().setSystemTime(new Date("2026-12-03T23:30:00Z"));
    try {
      render(<ManagerToday />);
    } finally {
      jest.useRealTimers();
    }
    const range = { from: "2026-12-04", to: "2026-12-04" };
    expect(m(useCalendarEntriesInRange)).toHaveBeenCalledWith(range);
    expect(m(useAbsencesInRange)).toHaveBeenCalledWith(range);
    expect(m(useAttendance)).toHaveBeenCalledWith(expect.objectContaining(range));
  });

  it("drops the scheduled column on a 404 instead of erroring, and shows off-today", () => {
    m(useCalendarEntriesInRange).mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new ApiError(404, "NOT_FOUND", "Assignment not found"),
    });
    m(useAttendance).mockReturnValue({ records: [att({})], hasNext: false, isLoading: false });
    m(useAbsencesInRange).mockReturnValue(ok([{ id: "a" }, { id: "b" }]));
    render(<ManagerToday today="2026-12-04" />);
    expect(screen.queryByRole("columnheader", { name: "Scheduled" })).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Checked In" })).toBeInTheDocument();
    expect(screen.getByText("Off today: 2")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("Needs me", () => {
  it("renders nothing when every count is zero", () => {
    const { container } = render(<ManagerActionRequired today="2026-12-04" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("treats a 403 review queue and a 404 job feed as nothing to do", () => {
    m(useSWR).mockReturnValue({ data: undefined, isLoading: false, error: new ApiError(403, "FORBIDDEN", "x") });
    m(useBroadcasts).mockReturnValue({
      broadcasts: [],
      isLoading: false,
      error: new ApiError(404, "NOT_FOUND", "x"),
    });
    const { container } = render(<ManagerActionRequired today="2026-12-04" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists only the non-zero items, each linked", () => {
    m(useAllPayslipRequests).mockReturnValue({ items: [{}, {}], hasNext: false, isLoading: false });
    m(useAttendance).mockReturnValue({
      records: [att({}), att({ is_verified: true }), att({ status: "EXPECTED" })],
      hasNext: false,
      isLoading: false,
    });
    render(<ManagerActionRequired today="2026-12-04" />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("2")).toBeInTheDocument();
    expect(within(items[0]).getByRole("link")).toHaveAttribute("href", "/payslips");
    expect(within(items[1]).getByText("1")).toBeInTheDocument();
    expect(within(items[1]).getByRole("link")).toHaveAttribute("href", "/attendance");
    expect(screen.queryByText("Review Queue")).not.toBeInTheDocument();
  });
});

describe("Open job requests", () => {
  it("orders soonest first, drops past and filled rows, caps at five", () => {
    const list = [
      job({ id: "late", shift_date: "2026-12-09" }),
      job({ id: "past", shift_date: "2026-12-01" }),
      job({ id: "filled", status: "FILLED", shift_date: "2026-12-04" }),
      job({ id: "today-pm", shift_date: "2026-12-04", shift_start_time: "14:00" }),
      job({ id: "today-am", shift_date: "2026-12-04", shift_start_time: "06:00", status: "PARTIALLY_FILLED" }),
    ];
    expect(upcomingOpenJobRequests(list, "2026-12-04").map((r) => r.id)).toEqual([
      "today-am",
      "today-pm",
      "late",
    ]);

    m(useBroadcasts).mockReturnValue({
      broadcasts: Array.from({ length: 7 }, (_, i) =>
        job({ id: `j${i}`, shift_date: `2026-12-1${9 - i}`, hotel: { id: "h", name: `H${i}`, city: "" } }),
      ),
      isLoading: false,
    });
    render(<ManagerOpenJobRequests today="2026-12-04" />);
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(within(rows[0]).getByText("H6")).toBeInTheDocument();
    expect(within(rows[0]).getByText("1/3 filled")).toBeInTheDocument();
  });
});

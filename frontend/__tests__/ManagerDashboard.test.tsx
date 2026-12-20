import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import useSWR, { mutate } from "swr";
import { ManagerToday } from "@/components/dashboard/ManagerToday";
import { ManagerTomorrow } from "@/components/dashboard/ManagerTomorrow";
import { ManagerActionRequired } from "@/components/dashboard/ManagerActionRequired";
import { ManagerWeek } from "@/components/dashboard/ManagerWeek";
import { useAssignmentsInRange } from "@/hooks/useAssignments";
import { useAttendance } from "@/hooks/useAttendance";
import { useAbsencesInRange } from "@/hooks/useCalendar";
import { useUserDirectory } from "@/hooks/useUsers";
import { useAllPayslipRequests } from "@/hooks/usePayslipRequests";
import { useOpenBroadcasts, useOpenRequests } from "@/hooks/useWorkRequests";
import { ApiError, attendanceApi, hrApi } from "@/lib/api";
import {
  buildHotelDays,
  placeWorkerHref,
  raiseJobHref,
  readPlacePrefill,
  readRaisePrefill,
  buildWeekStrip,
  weekKeys,
} from "@/lib/dashboard";
import { useAuthStore } from "@/stores/auth";
import type { Assignment, Attendance, AuthUser, Role, UserSummary, WorkRequest } from "@/lib/types";
// The REAL permission matrix, imported rather than restated. A tool once
// required a token WORKER does not hold while 100+ tests passed on fabricated
// permissions; every user below is built from this.
import { ROLE_PERMISSIONS } from "../../backend/src/config/constants";
import "@/lib/i18n";

/**
 * The staffing dashboard (owner redesign 2026-12-04): names, actions,
 * fill-the-gap links and a look-ahead. Covers the arithmetic, that each
 * action calls the helper its own page uses with the right id and then
 * revalidates, that actions follow the real permission matrix, and that every
 * date asked for is Frankfurt's.
 */

jest.mock("@/hooks/useAssignments", () => ({ useAssignmentsInRange: jest.fn() }));
jest.mock("@/hooks/useAttendance", () => ({ useAttendance: jest.fn() }));
jest.mock("@/hooks/useCalendar", () => ({ useAbsencesInRange: jest.fn() }));
jest.mock("@/hooks/useUsers", () => ({ useUserDirectory: jest.fn() }));
jest.mock("@/hooks/usePayslipRequests", () => ({ useAllPayslipRequests: jest.fn() }));
jest.mock("@/hooks/useWorkRequests", () => ({ useOpenBroadcasts: jest.fn(), useOpenRequests: jest.fn() }));
// ApiError stays real: the 403/404 handling branches on `instanceof`.
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  attendanceApi: {},
  hrApi: { fulfilPayrollRequest: jest.fn() },
  employeesApi: { getReviewQueue: jest.fn() },
}));
jest.mock("swr", () => ({ __esModule: true, default: jest.fn(), mutate: jest.fn() }));
jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const m = <T,>(fn: T) => fn as unknown as jest.Mock;
const DAY = "2026-12-04";

function userFor(role: Role): AuthUser {
  const permissions = ROLE_PERMISSIONS[role.toUpperCase() as keyof typeof ROLE_PERMISSIONS];
  if (!permissions) throw new Error(`ROLE_PERMISSIONS has no ${role}`);
  return { id: "me", role, permissions: [...permissions], first_name: "M", last_name: "M" } as unknown as AuthUser;
}
const signIn = (role: Role) => act(() => useAuthStore.setState({ user: userFor(role) }));

let seq = 0;
const asg = (o: Partial<Assignment>): Assignment => {
  seq += 1;
  return {
    id: `a${seq}`,
    worker_id: `w${seq}`,
    hotel_id: "h1",
    status: "CONFIRMED",
    day: DAY,
    worker_name: `Worker ${seq}`,
    shift_start_time: "08:00",
    shift_end_time: "16:00",
    hotel: { id: "h1", name: "Adlon" },
    ...o,
  } as Assignment;
};

const att = (o: Partial<Attendance>): Attendance => {
  seq += 1;
  return {
    id: `att${seq}`,
    assignment_id: "?",
    worker_id: "w",
    hotel_id: "h1",
    status: "PRESENT",
    check_in_at: "2026-12-04T07:02:00Z",
    ...o,
  } as Attendance;
};

const job = (o: Partial<WorkRequest>): WorkRequest => {
  seq += 1;
  return {
    id: `j${seq}`,
    hotel_id: "h1",
    hotel: { id: "h1", name: "Adlon", city: "Berlin" },
    status: "OPEN",
    shift_date: "2026-12-05",
    shift_start_time: "08:00",
    shift_end_time: "16:00",
    workers_needed: 3,
    workers_confirmed: 1,
    ...o,
  } as WorkRequest;
};

const person = (id: string, first: string, phone: string | null = null) =>
  [id, { id, first_name: first, last_name: "X", phone } as UserSummary] as const;

const ok = <T,>(data: T) => ({ data, isLoading: false, error: undefined });

beforeEach(() => {
  jest.clearAllMocks();
  seq = 0;
  useAuthStore.setState({ user: userFor("manager") });
  m(useAssignmentsInRange).mockReturnValue(ok([]));
  m(useAbsencesInRange).mockReturnValue(ok([]));
  m(useUserDirectory).mockReturnValue(ok(new Map()));
  m(useAttendance).mockReturnValue({ records: [], hasNext: false, isLoading: false, error: undefined });
  m(useAllPayslipRequests).mockReturnValue({ items: [], hasNext: false, isLoading: false, error: undefined });
  m(useOpenBroadcasts).mockReturnValue({ broadcasts: [], hasNext: false, isLoading: false, error: undefined, available: true });
  m(useOpenRequests).mockReturnValue({ requests: [], hasNext: false, isLoading: false, error: undefined });
  m(useSWR).mockReturnValue(ok([]));
  m(hrApi.fulfilPayrollRequest).mockResolvedValue({});
});

/** Whether the action asked swr's global mutate to revalidate this key. */
const revalidated = (key: unknown[]) =>
  m(mutate).mock.calls.some(([match]) => typeof match === "function" && match(key));

describe("Today: the day's shape, by name", () => {
  it("places each person in a state, and flags overdue only once their shift has started", () => {
    const checkedIn = asg({});
    const late = asg({});
    const missing = asg({ shift_start_time: "07:00" });
    const notYet = asg({ shift_start_time: "14:00" });
    const noShow = asg({ status: "NO_SHOW" });
    const cancelled = asg({ status: "CANCELLED" });
    const [hotel] = buildHotelDays(
      [checkedIn, late, missing, notYet, noShow, cancelled],
      [att({ assignment_id: checkedIn.id }), att({ assignment_id: late.id, status: "LATE" })],
      new Map([person(missing.worker_id, "Ana", "+49301234567")]),
      "09:15",
    );
    expect(hotel!.counts).toEqual({ scheduled: 5, checkedIn: 2, absent: 1, notYetIn: 2 });
    const by = (id: string) => hotel!.people.find((p) => p.assignmentId === id)!;
    expect(by(late.id)).toMatchObject({ state: "in", late: true });
    expect(by(missing.id)).toMatchObject({ state: "notYetIn", overdue: true, phone: "+49301234567" });
    expect(by(notYet.id)).toMatchObject({ state: "notYetIn", overdue: false });
    expect(by(noShow.id)).toMatchObject({ state: "absent", noShow: true });
    expect(hotel!.people.some((p) => p.assignmentId === cancelled.id)).toBe(false);
  });

  it("renders names, a tel: link for someone missing, and who is off", () => {
    const present = asg({ worker_name: "Ben Present" });
    const missing = asg({ worker_name: "Ana Missing", shift_start_time: "00:00" });
    m(useAssignmentsInRange).mockReturnValue(ok([present, missing]));
    m(useAttendance).mockReturnValue({ records: [att({ assignment_id: present.id })], isLoading: false });
    m(useUserDirectory).mockReturnValue(
      ok(new Map([person(missing.worker_id, "Ana", "+49301234567"), person("w9", "Cleo")])),
    );
    m(useAbsencesInRange).mockReturnValue(ok([{ worker_id: "w9" }]));
    render(<ManagerToday today={DAY} />);
    expect(screen.getByText("Ben Present")).toBeInTheDocument();
    expect(screen.getByText("Ana Missing")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+49301234567" })).toHaveAttribute("href", "tel:+49301234567");
    expect(screen.getByText(/Off today: 1/)).toBeInTheDocument();
    expect(screen.getByText("Cleo X")).toBeInTheDocument();
  });

  it("asks for the Berlin day, not the UTC one -- today and tomorrow", () => {
    // 23:30 UTC on Dec 3 is already Dec 4 in Berlin: the night-shift case.
    jest.useFakeTimers().setSystemTime(new Date("2026-12-03T23:30:00Z"));
    try {
      render(<ManagerToday />);
      render(<ManagerTomorrow />);
    } finally {
      jest.useRealTimers();
    }
    // One week-long read serves Today, Tomorrow and the week strip.
    expect(m(useAssignmentsInRange)).toHaveBeenCalledWith({ from: "2026-12-04", to: "2026-12-10" });
    expect(m(useAssignmentsInRange).mock.calls.every(([r]) => r.from === "2026-12-04")).toBe(true);
    expect(m(useAbsencesInRange)).toHaveBeenCalledWith({ from: "2026-12-04", to: "2026-12-04" });
    expect(m(useAttendance)).toHaveBeenCalledWith(expect.objectContaining({ from: "2026-12-04", to: "2026-12-04" }));
  });

  it("slices today and tomorrow out of the shared week by day", () => {
    m(useAssignmentsInRange).mockReturnValue(
      ok([asg({ worker_name: "Today Tina" }), asg({ worker_name: "Tomorrow Tom", day: "2026-12-05" })]),
    );
    const { unmount } = render(<ManagerToday today={DAY} />);
    expect(screen.getByText("Today Tina")).toBeInTheDocument();
    expect(screen.queryByText("Tomorrow Tom")).not.toBeInTheDocument();
    unmount();
    render(<ManagerTomorrow today={DAY} />);
    expect(screen.getByText("Tomorrow Tom")).toBeInTheDocument();
    expect(screen.queryByText("Today Tina")).not.toBeInTheDocument();
  });

  it("keeps the names when attendance fails, and shows tomorrow without actions", () => {
    m(useAssignmentsInRange).mockReturnValue(ok([asg({ worker_name: "Ana" })]));
    m(useAttendance).mockReturnValue({ records: [], isLoading: false, error: new Error("x") });
    const { unmount } = render(<ManagerToday today={DAY} />);
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    unmount();

    m(useAssignmentsInRange).mockReturnValue(ok([asg({ worker_name: "Tom", status: "NO_SHOW", day: "2026-12-05" })]));
    render(<ManagerTomorrow today={DAY} />);
    expect(screen.getByText("Tom")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("Raise job request")).not.toBeInTheDocument();
  });
});

describe("Actions", () => {
  // Attendance verification removed (owner, 2026-12-17): a checked-in
  // worker on Today has no Verify button any more.
  it("offers no Verify button for a checked-in worker", () => {
    const a = asg({ worker_name: "Ana" });
    m(useAssignmentsInRange).mockReturnValue(ok([a]));
    m(useAttendance).mockReturnValue({ records: [att({ id: "att-77", assignment_id: a.id })], isLoading: false });
    render(<ManagerToday today={DAY} />);
    expect(screen.queryByRole("button", { name: /^Verify/ })).not.toBeInTheDocument();
  });

  it("mark fulfilled calls hrApi.fulfilPayrollRequest and revalidates payslips", async () => {
    m(useAllPayslipRequests).mockReturnValue({
      items: [{ id: "ps-9", worker_id: "w1", period_start: "2026-11-01", period_end: "2026-11-30" }],
      hasNext: false,
      isLoading: false,
    });
    m(useUserDirectory).mockReturnValue(ok(new Map([person("w1", "Ana")])));
    render(<ManagerActionRequired today={DAY} />);
    await userEvent.click(screen.getByRole("button", { name: "Mark fulfilled: Ana X" }));
    expect(hrApi.fulfilPayrollRequest).toHaveBeenCalledWith("ps-9");
    expect(revalidated(["payslip-requests-all", {}])).toBe(true);
  });

  it("shows the server's error inline and re-enables the button when an action fails", async () => {
    m(hrApi.fulfilPayrollRequest).mockRejectedValue(new ApiError(409, "CONFLICT", "Already fulfilled"));
    m(useAllPayslipRequests).mockReturnValue({
      items: [{ id: "ps-9", worker_id: "w1", period_start: "2026-11-01", period_end: "2026-11-30" }],
      hasNext: false,
      isLoading: false,
    });
    m(useUserDirectory).mockReturnValue(ok(new Map([person("w1", "Ana")])));
    render(<ManagerActionRequired today={DAY} />);
    const button = screen.getByRole("button", { name: "Mark fulfilled: Ana X" });
    await userEvent.click(button);
    expect(await screen.findByText("Already fulfilled")).toBeInTheDocument();
    expect(button).toBeEnabled();
  });

  // D9 (2026-12-20; MA-9 / RM-A2): the count is the server's open-request
  // definition, broadcast or not -- not the broadcasts list, which left out
  // ordinary requests and disagreed with Analytics.
  it("counts open requests from the server's live list, not the broadcasts list", () => {
    m(useOpenBroadcasts).mockReturnValue({ broadcasts: [], isLoading: false, available: true });
    m(useOpenRequests).mockReturnValue({
      requests: [job({ id: "r1", shift_date: DAY }), job({ id: "r2", shift_date: DAY })],
      hasNext: false,
      isLoading: false,
    });
    render(<ManagerActionRequired today={DAY} />);
    expect(screen.getByText("Open job requests").closest("li")).toHaveTextContent(/^2/);
  });

  it.each(["admin", "manager", "regional_manager"] as Role[])("offers every action to %s", (role) => {
    signIn(role);
    const a = asg({ worker_name: "Ana" });
    m(useAssignmentsInRange).mockReturnValue(ok([a, asg({ worker_name: "Gone", status: "NO_SHOW" })]));
    m(useAttendance).mockReturnValue({ records: [att({ assignment_id: a.id })], isLoading: false });
    m(useOpenBroadcasts).mockReturnValue({ broadcasts: [job({ shift_date: DAY })], isLoading: false, available: true });
    m(useOpenRequests).mockReturnValue({ requests: [job({ shift_date: DAY })], isLoading: false });
    m(useAllPayslipRequests).mockReturnValue({
      items: [{ id: "p", worker_id: "w1", period_start: "2026-11-01", period_end: "2026-11-30" }],
      isLoading: false,
    });
    render(
      <>
        <ManagerToday today={DAY} />
        <ManagerActionRequired today={DAY} />
      </>,
    );
    expect(screen.getByRole("button", { name: /^Mark fulfilled/ })).toBeInTheDocument();
    expect(screen.getByText("Raise job request")).toBeInTheDocument();
    expect(screen.getByText("Place worker")).toBeInTheDocument();
  });

  it.each(["worker", "checker"] as Role[])("hides every action from %s (real ROLE_PERMISSIONS)", (role) => {
    signIn(role);
    const a = asg({ worker_name: "Ana" });
    m(useAssignmentsInRange).mockReturnValue(ok([a, asg({ status: "NO_SHOW" })]));
    m(useAttendance).mockReturnValue({ records: [att({ assignment_id: a.id })], isLoading: false });
    m(useOpenBroadcasts).mockReturnValue({ broadcasts: [job({ shift_date: DAY })], isLoading: false, available: true });
    m(useOpenRequests).mockReturnValue({ requests: [job({ shift_date: DAY })], isLoading: false });
    m(useAllPayslipRequests).mockReturnValue({
      items: [{ id: "p", worker_id: "w1", period_start: "2026-11-01", period_end: "2026-11-30" }],
      isLoading: false,
    });
    render(
      <>
        <ManagerToday today={DAY} />
        <ManagerWeek today={DAY} />
        <ManagerActionRequired today={DAY} />
      </>,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("Raise job request")).not.toBeInTheDocument();
    expect(screen.queryByText("Place worker")).not.toBeInTheDocument();
  });

  it("drops the fill-gap links while job dispatch is off (404)", () => {
    signIn("admin");
    m(useAssignmentsInRange).mockReturnValue(ok([asg({ status: "NO_SHOW" })]));
    m(useOpenBroadcasts).mockReturnValue({
      broadcasts: [],
      isLoading: false,
      error: new ApiError(404, "NOT_FOUND", "x"),
      available: false,
    });
    render(<ManagerToday today={DAY} />);
    expect(screen.queryByText("Raise job request")).not.toBeInTheDocument();
    expect(screen.queryByText("Place worker")).not.toBeInTheDocument();
  });
});

describe("Fill the gaps", () => {
  it("prefills the no-show's hotel, day and shift into the existing forms", () => {
    m(useAssignmentsInRange).mockReturnValue(
      ok([asg({ hotel_id: "h7", status: "NO_SHOW", shift_start_time: "06:00", shift_end_time: "14:30" })]),
    );
    render(<ManagerToday today={DAY} />);
    expect(screen.getByText("Raise job request")).toHaveAttribute(
      "href",
      "/requests/broadcasts/new?hotel_id=h7&shift_date=2026-12-04&shift_start_time=06%3A00&shift_end_time=14%3A30&headcount=1",
    );
    expect(screen.getByText("Place worker")).toHaveAttribute(
      "href",
      "/assignments/calendar-entries/new?hotel_id=h7&day=2026-12-04",
    );
  });

  it("round-trips through the forms' readers and drops malformed values", () => {
    const raise = new URL(
      raiseJobHref({ hotel_id: "h1", shift_date: DAY, shift_start_time: "08:00", shift_end_time: "16:00", headcount: "2" }),
      "http://x",
    ).searchParams;
    expect(readRaisePrefill(raise)).toEqual({
      hotel_id: "h1",
      shift_date: DAY,
      shift_start_time: "08:00",
      shift_end_time: "16:00",
      headcount: "2",
    });
    const place = new URL(placeWorkerHref({ hotel_id: "h1", day: DAY }), "http://x").searchParams;
    expect(readPlacePrefill(place)).toEqual({ hotel_id: "h1", day: DAY });
    expect(readRaisePrefill(new URLSearchParams("shift_date=tomorrow&shift_start_time=8am&headcount=0"))).toEqual({
      hotel_id: undefined,
      shift_date: undefined,
      shift_start_time: undefined,
      shift_end_time: undefined,
      headcount: undefined,
    });
  });
});

describe("Needs me", () => {
  it("renders nothing when every count is zero", () => {
    const { container } = render(<ManagerActionRequired today={DAY} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("treats a 403 review queue and a 404 job feed as nothing to do", () => {
    m(useSWR).mockReturnValue({ data: undefined, isLoading: false, error: new ApiError(403, "FORBIDDEN", "x") });
    m(useOpenBroadcasts).mockReturnValue({
      broadcasts: [],
      isLoading: false,
      error: new ApiError(404, "NOT_FOUND", "x"),
      available: false,
    });
    const { container } = render(<ManagerActionRequired today={DAY} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists only the non-zero items, each linked, and never attendance to verify", () => {
    m(useAttendance).mockReturnValue({
      records: [att({}), att({ status: "EXPECTED" })],
      hasNext: false,
      isLoading: false,
    });
    m(useAllPayslipRequests).mockReturnValue({
      items: [{ id: "ps-9", worker_id: "w1", period_start: "2026-11-01", period_end: "2026-11-30" }],
      hasNext: false,
      isLoading: false,
    });
    render(<ManagerActionRequired today={DAY} />);
    expect(screen.getByRole("link", { name: /Payslip Requests/ })).toHaveAttribute("href", "/payslips");
    expect(screen.queryByText(/Attendance to verify/)).not.toBeInTheDocument();
    expect(screen.queryByText("Review Queue")).not.toBeInTheDocument();
    expect(screen.queryByText("Open job requests")).not.toBeInTheDocument();
  });
});

describe("This week at a glance", () => {
  it("is today and the next six Berlin days, across month end and DST", () => {
    expect(weekKeys(DAY)).toEqual([
      "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10",
    ]);
    expect(weekKeys("2026-12-29").slice(2, 5)).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);
    // 2026-10-25 is the October DST change in Berlin: still one row per day.
    expect(weekKeys("2026-10-23")).toEqual([
      "2026-10-23", "2026-10-24", "2026-10-25", "2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29",
    ]);
  });

  it("counts per hotel and day, marks unfilled headcount and empty days", () => {
    const days = weekKeys(DAY);
    const rows = buildWeekStrip(
      [
        asg({}),
        asg({}),
        asg({ status: "CANCELLED" }),
        asg({ day: "2026-12-06" }),
        asg({ day: "2026-12-11" }), // outside the week
        asg({ hotel_id: "h2", hotel: { id: "h2", name: "Bristol" } as Assignment["hotel"] }),
      ],
      [
        job({ shift_date: "2026-12-05", workers_needed: 3, workers_confirmed: 1 }),
        job({ shift_date: "2026-12-05", workers_needed: 1, workers_confirmed: 0 }),
        job({ shift_date: "2026-12-06", status: "FILLED" }),
        job({ shift_date: "2026-12-12" }),
      ],
      days,
    );
    expect(rows.map((r) => r.hotelName)).toEqual(["Adlon", "Bristol"]);
    const adlon = rows[0]!.cells;
    expect(adlon.map((c) => c.scheduled)).toEqual([2, 0, 1, 0, 0, 0, 0]);
    expect(adlon[1]).toEqual({ day: "2026-12-05", scheduled: 0, unfilled: 3, empty: true });
    expect(adlon[2]).toMatchObject({ unfilled: 0, empty: false });
    // A hotel with no shifts all week is not seven "empty" days.
    const quiet = buildWeekStrip([], [job({ hotel_id: "h3", shift_date: DAY })], days)[0]!;
    expect(quiet.cells.every((c) => !c.empty)).toBe(true);
    expect(quiet.cells[0]!.unfilled).toBe(2);
  });

  it("renders the strip with today's column marked, markers, links and totals", () => {
    m(useAssignmentsInRange).mockReturnValue(
      ok([asg({}), asg({ hotel_id: "h2", hotel: { id: "h2", name: "Bristol" } as Assignment["hotel"] })]),
    );
    m(useOpenBroadcasts).mockReturnValue({
      broadcasts: [job({ shift_date: "2026-12-05", workers_needed: 2, workers_confirmed: 0 })],
      isLoading: false,
      available: true,
    });
    render(<ManagerWeek today={DAY} />);
    const headers = screen.getAllByRole("columnheader");
    expect(headers).toHaveLength(8);
    expect(headers[1]).toHaveAttribute("aria-current", "date");
    expect(headers[1]).toHaveTextContent("Today");
    expect(headers[2]).not.toHaveAttribute("aria-current");
    expect(screen.getAllByText("2 unfilled")).toHaveLength(2); // Adlon's cell and the total
    const total = screen.getByRole("rowheader", { name: "Total" }).closest("tr")!;
    expect(within(total).getAllByRole("cell")[0]).toHaveTextContent("2");
    // Each cell deep-links its own day, not just the calendar's current week.
    const links = screen.getAllByRole("link");
    expect(links[0]).toHaveAttribute("href", `/calendar?date=${DAY}`);
    expect(links[1]).toHaveAttribute("href", "/calendar?date=2026-12-05");
  });

  it("keeps the strip when the job-request feed 404s (job dispatch off)", () => {
    m(useOpenBroadcasts).mockReturnValue({
      broadcasts: [],
      isLoading: false,
      error: new ApiError(404, "NOT_FOUND", "x"),
      available: false,
    });
    m(useAssignmentsInRange).mockReturnValue(ok([asg({})]));
    render(<ManagerWeek today={DAY} />);
    expect(screen.getByRole("rowheader", { name: "Adlon" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

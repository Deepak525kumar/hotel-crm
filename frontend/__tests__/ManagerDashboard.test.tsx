import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import useSWR, { mutate } from "swr";
import { ManagerToday } from "@/components/dashboard/ManagerToday";
import { ManagerTomorrow } from "@/components/dashboard/ManagerTomorrow";
import { ManagerActionRequired } from "@/components/dashboard/ManagerActionRequired";
import { ManagerOpenJobRequests } from "@/components/dashboard/ManagerOpenJobRequests";
import { useAssignmentsInRange } from "@/hooks/useAssignments";
import { useAttendance } from "@/hooks/useAttendance";
import { useAbsencesInRange } from "@/hooks/useCalendar";
import { useUserDirectory } from "@/hooks/useUsers";
import { useAllPayslipRequests } from "@/hooks/usePayslipRequests";
import { useOpenBroadcasts } from "@/hooks/useWorkRequests";
import { ApiError, attendanceApi, hrApi, workRequestsApi } from "@/lib/api";
import {
  addDaysToKey,
  buildHotelDays,
  placeWorkerHref,
  raiseJobHref,
  readPlacePrefill,
  readRaisePrefill,
  upcomingOpenJobRequests,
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
jest.mock("@/hooks/useWorkRequests", () => ({ useOpenBroadcasts: jest.fn() }));
// ApiError stays real: the 403/404 handling branches on `instanceof`.
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  attendanceApi: { verify: jest.fn() },
  hrApi: { fulfilPayrollRequest: jest.fn() },
  workRequestsApi: { manualCloseBroadcast: jest.fn() },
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
    is_verified: false,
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
  m(useSWR).mockReturnValue(ok([]));
  m(attendanceApi.verify).mockResolvedValue({});
  m(hrApi.fulfilPayrollRequest).mockResolvedValue({});
  m(workRequestsApi.manualCloseBroadcast).mockResolvedValue({});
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
    expect(m(useAssignmentsInRange)).toHaveBeenCalledWith({ from: "2026-12-04", to: "2026-12-04" });
    expect(m(useAbsencesInRange)).toHaveBeenCalledWith({ from: "2026-12-04", to: "2026-12-04" });
    expect(m(useAttendance)).toHaveBeenCalledWith(expect.objectContaining({ from: "2026-12-04", to: "2026-12-04" }));
    expect(m(useAssignmentsInRange)).toHaveBeenCalledWith({ from: "2026-12-05", to: "2026-12-05" });
  });

  it("keeps the names when attendance fails, and shows tomorrow without actions", () => {
    m(useAssignmentsInRange).mockReturnValue(ok([asg({ worker_name: "Ana" })]));
    m(useAttendance).mockReturnValue({ records: [], isLoading: false, error: new Error("x") });
    const { unmount } = render(<ManagerToday today={DAY} />);
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    unmount();

    m(useAssignmentsInRange).mockReturnValue(ok([asg({ worker_name: "Tom", status: "NO_SHOW" })]));
    render(<ManagerTomorrow today={DAY} />);
    expect(screen.getByText("Tom")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("Raise broadcast")).not.toBeInTheDocument();
  });
});

describe("Actions", () => {
  it("verify calls attendanceApi.verify with the record id and revalidates attendance", async () => {
    const a = asg({ worker_name: "Ana" });
    m(useAssignmentsInRange).mockReturnValue(ok([a]));
    m(useAttendance).mockReturnValue({ records: [att({ id: "att-77", assignment_id: a.id })], isLoading: false });
    render(<ManagerToday today={DAY} />);
    await userEvent.click(screen.getByRole("button", { name: "Verify: Ana" }));
    expect(attendanceApi.verify).toHaveBeenCalledWith("att-77");
    expect(revalidated(["attendance", {}])).toBe(true);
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

  it("close asks first, then calls manualCloseBroadcast and revalidates job requests", async () => {
    m(useOpenBroadcasts).mockReturnValue({
      broadcasts: [job({ id: "jr-5", shift_date: DAY })],
      isLoading: false,
      available: true,
    });
    render(<ManagerOpenJobRequests today={DAY} />);
    await userEvent.click(screen.getByRole("button", { name: /^Close broadcast: Adlon/ }));
    expect(workRequestsApi.manualCloseBroadcast).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Close broadcast" }));
    expect(workRequestsApi.manualCloseBroadcast).toHaveBeenCalledWith("jr-5");
    expect(revalidated(["work-requests-broadcasts", {}])).toBe(true);
  });

  it("shows the server's error inline and re-enables the button when an action fails", async () => {
    m(attendanceApi.verify).mockRejectedValue(new ApiError(409, "CONFLICT", "Already verified"));
    const a = asg({ worker_name: "Ana" });
    m(useAssignmentsInRange).mockReturnValue(ok([a]));
    m(useAttendance).mockReturnValue({ records: [att({ assignment_id: a.id })], isLoading: false });
    render(<ManagerToday today={DAY} />);
    const button = screen.getByRole("button", { name: "Verify: Ana" });
    await userEvent.click(button);
    expect(await screen.findByText("Already verified")).toBeInTheDocument();
    expect(button).toBeEnabled();
  });

  it.each(["admin", "manager", "regional_manager"] as Role[])("offers every action to %s", (role) => {
    signIn(role);
    const a = asg({ worker_name: "Ana" });
    m(useAssignmentsInRange).mockReturnValue(ok([a, asg({ worker_name: "Gone", status: "NO_SHOW" })]));
    m(useAttendance).mockReturnValue({ records: [att({ assignment_id: a.id })], isLoading: false });
    m(useOpenBroadcasts).mockReturnValue({ broadcasts: [job({ shift_date: DAY })], isLoading: false, available: true });
    m(useAllPayslipRequests).mockReturnValue({
      items: [{ id: "p", worker_id: "w1", period_start: "2026-11-01", period_end: "2026-11-30" }],
      isLoading: false,
    });
    render(
      <>
        <ManagerToday today={DAY} />
        <ManagerOpenJobRequests today={DAY} />
        <ManagerActionRequired today={DAY} />
      </>,
    );
    expect(screen.getByRole("button", { name: "Verify: Ana" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Close broadcast/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Mark fulfilled/ })).toBeInTheDocument();
    expect(screen.getAllByText("Raise broadcast")).toHaveLength(2);
    expect(screen.getAllByText("Place worker")).toHaveLength(2);
  });

  it.each(["worker", "checker"] as Role[])("hides every action from %s (real ROLE_PERMISSIONS)", (role) => {
    signIn(role);
    const a = asg({ worker_name: "Ana" });
    m(useAssignmentsInRange).mockReturnValue(ok([a, asg({ status: "NO_SHOW" })]));
    m(useAttendance).mockReturnValue({ records: [att({ assignment_id: a.id })], isLoading: false });
    m(useOpenBroadcasts).mockReturnValue({ broadcasts: [job({ shift_date: DAY })], isLoading: false, available: true });
    m(useAllPayslipRequests).mockReturnValue({
      items: [{ id: "p", worker_id: "w1", period_start: "2026-11-01", period_end: "2026-11-30" }],
      isLoading: false,
    });
    render(
      <>
        <ManagerToday today={DAY} />
        <ManagerOpenJobRequests today={DAY} />
        <ManagerActionRequired today={DAY} />
      </>,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("Raise broadcast")).not.toBeInTheDocument();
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
    expect(screen.queryByText("Raise broadcast")).not.toBeInTheDocument();
    expect(screen.queryByText("Place worker")).not.toBeInTheDocument();
  });
});

describe("Fill the gaps", () => {
  it("prefills the no-show's hotel, day and shift into the existing forms", () => {
    m(useAssignmentsInRange).mockReturnValue(
      ok([asg({ hotel_id: "h7", status: "NO_SHOW", shift_start_time: "06:00", shift_end_time: "14:30" })]),
    );
    render(<ManagerToday today={DAY} />);
    expect(screen.getByText("Raise broadcast")).toHaveAttribute(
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

  it("asks for the unfilled headcount when raising from an open request", () => {
    m(useOpenBroadcasts).mockReturnValue({
      broadcasts: [job({ shift_date: DAY, workers_needed: 4, workers_confirmed: 1 })],
      isLoading: false,
      available: true,
    });
    render(<ManagerOpenJobRequests today={DAY} />);
    expect(screen.getByText("Raise broadcast").getAttribute("href")).toContain("headcount=3");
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

  it("lists only the non-zero items, each linked", () => {
    m(useAttendance).mockReturnValue({
      records: [att({}), att({ is_verified: true }), att({ status: "EXPECTED" })],
      hasNext: false,
      isLoading: false,
    });
    render(<ManagerActionRequired today={DAY} />);
    expect(screen.getByRole("link", { name: /Attendance to verify today/ })).toHaveAttribute("href", "/attendance");
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.queryByText("Payslip Requests")).not.toBeInTheDocument();
    expect(screen.queryByText("Review Queue")).not.toBeInTheDocument();
    expect(screen.queryByText("Open job requests")).not.toBeInTheDocument();
  });
});

describe("The week ahead", () => {
  it("keeps seven Berlin days, soonest first, grouped by day", () => {
    const list = [
      job({ id: "d8", shift_date: "2026-12-11" }),
      job({ id: "d7", shift_date: "2026-12-10" }),
      job({ id: "past", shift_date: "2026-12-01" }),
      job({ id: "filled", status: "FILLED", shift_date: DAY }),
      job({ id: "pm", shift_date: DAY, shift_start_time: "14:00" }),
      job({ id: "am", shift_date: DAY, shift_start_time: "06:00", status: "PARTIALLY_FILLED" }),
    ];
    const to = addDaysToKey(DAY, 6);
    expect(to).toBe("2026-12-10");
    expect(upcomingOpenJobRequests(list, DAY, to).map((r) => r.id)).toEqual(["am", "pm", "d7"]);
    expect(addDaysToKey("2026-12-31", 1)).toBe("2027-01-01");
    // Across the October DST change, still exactly one calendar day each.
    expect(addDaysToKey("2026-10-24", 1)).toBe("2026-10-25");
    expect(addDaysToKey("2026-10-25", 1)).toBe("2026-10-26");

    m(useOpenBroadcasts).mockReturnValue({ broadcasts: list, isLoading: false, available: true });
    render(<ManagerOpenJobRequests today={DAY} />);
    const sections = screen.getAllByRole("region");
    expect(sections).toHaveLength(2);
    expect(within(sections[0]!).getByText("Today")).toBeInTheDocument();
    expect(within(sections[0]!).getAllByText("Adlon")).toHaveLength(2);
    expect(within(sections[1]!).getAllByText("Adlon")).toHaveLength(1);
  });
});

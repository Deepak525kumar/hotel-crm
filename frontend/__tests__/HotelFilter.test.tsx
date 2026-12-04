import { fireEvent, render, screen } from "@testing-library/react";
import {
  HotelFilter,
  canChooseHotel,
  hotelFilterFor,
} from "@/components/filters/HotelFilter";
import WorkRequestsPage from "@/app/(protected)/requests/page";
import { useHotels } from "@/hooks/useHotels";
import { useWorkRequests } from "@/hooks/useWorkRequests";
import { useAuthStore } from "@/stores/auth";
import type { AuthUser, Role } from "@/lib/types";
// Side-effect import: real copy, so "All hotels" / "Hotel" are asserted as
// text rather than as raw key paths that would match for the wrong reason.
import "@/lib/i18n";

/**
 * The shared hotel picker (PR 1 of 3, hotel filters on web list pages).
 *
 * The rule that matters is WHO sees it. Role gates here are exact-match, and
 * the codebase's most repeated bug is a check that lists `manager` and
 * silently leaves `regional_manager` out -- RM is the role with a whole group
 * of hotels to choose between, so it is asserted by name below.
 */

jest.mock("@/hooks/useHotels", () => ({
  useHotels: jest.fn(),
  useHotel: jest.fn(() => ({ data: undefined })),
}));
jest.mock("@/hooks/useWorkRequests", () => ({
  useWorkRequests: jest.fn(),
}));

const mockHotels = useHotels as jest.Mock;
const mockWorkRequests = useWorkRequests as jest.Mock;

const HOTELS = [
  { id: "h-1", name: "Hotel Adlon" },
  { id: "h-2", name: "Hotel Bristol" },
];

function userOf(role: Role, scope: Partial<AuthUser> = {}): AuthUser {
  return {
    id: "u1",
    email: "u1@example.com",
    first_name: "Test",
    last_name: "User",
    role,
    preferred_language: null,
    ...scope,
  } as AuthUser;
}

const hotelManager = userOf("manager", { scope_hotel_id: "h-1", scope_hotel_group_id: "g-1" });
const regionalManager = userOf("regional_manager", { scope_hotel_id: null, scope_hotel_group_id: "g-1" });
const admin = userOf("admin", { scope_hotel_id: null, scope_hotel_group_id: null });

beforeEach(() => {
  jest.clearAllMocks();
  mockHotels.mockReturnValue({ hotels: HOTELS });
  mockWorkRequests.mockReturnValue({ requests: [], isLoading: false, error: undefined, hasNext: true });
});

describe("canChooseHotel", () => {
  it("hides the picker from a hotel manager -- their scope is one hotel", () => {
    expect(canChooseHotel(hotelManager)).toBe(false);
  });

  it("shows it to a regional manager and an admin", () => {
    expect(canChooseHotel(regionalManager)).toBe(true);
    expect(canChooseHotel(admin)).toBe(true);
  });

  it("never shows it to worker or checker, whom the server self-scopes", () => {
    expect(canChooseHotel(userOf("worker"))).toBe(false);
    expect(canChooseHotel(userOf("checker"))).toBe(false);
  });

  it("hides it for a scoped role with no scope at all (mobile's `none`)", () => {
    expect(
      canChooseHotel(userOf("regional_manager", { scope_hotel_id: null, scope_hotel_group_id: null })),
    ).toBe(false);
  });
});

describe("hotelFilterFor", () => {
  it('maps "All hotels" to no filter, not an empty-string filter', () => {
    expect(hotelFilterFor("")).toBeUndefined();
    expect(hotelFilterFor(null)).toBeUndefined();
    expect(hotelFilterFor("h-2")).toBe("h-2");
  });
});

describe("<HotelFilter>", () => {
  it("renders nothing, and fetches no hotels, for a hotel manager", () => {
    useAuthStore.setState({ user: hotelManager, status: "authenticated" });
    const { container } = render(<HotelFilter value="" onChange={() => {}} />);
    expect(container).toBeEmptyDOMElement();
    expect(mockHotels).not.toHaveBeenCalled();
  });

  it.each([
    ["regional_manager", regionalManager],
    ["admin", admin],
  ] as const)("renders the scoped hotel list for %s", (_role, user) => {
    useAuthStore.setState({ user, status: "authenticated" });
    const onChange = jest.fn();
    render(<HotelFilter value="" onChange={onChange} />);

    const select = screen.getByLabelText("Hotel");
    expect(screen.getByRole("option", { name: "All hotels" })).toHaveValue("");
    expect(screen.getByRole("option", { name: "Hotel Bristol" })).toBeInTheDocument();

    fireEvent.change(select, { target: { value: "h-2" } });
    expect(onChange).toHaveBeenCalledWith("h-2");
  });
});

describe("/requests hotel filter", () => {
  it("sends the chosen hotel to the API and returns to page 1", () => {
    useAuthStore.setState({ user: regionalManager, status: "authenticated" });
    render(<WorkRequestsPage />);

    // Unfiltered first: no hotel_id key at all.
    expect(mockWorkRequests).toHaveBeenLastCalledWith(
      expect.objectContaining({ hotel_id: undefined, page: 1 }),
    );

    // Page forward first, so the reset is actually observable.
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(mockWorkRequests).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));

    // Staying on page 2 of the old result set would show an empty table for
    // a hotel that does have rows.
    fireEvent.change(screen.getByLabelText("Hotel"), { target: { value: "h-1" } });
    expect(mockWorkRequests).toHaveBeenLastCalledWith(
      expect.objectContaining({ hotel_id: "h-1", page: 1 }),
    );

    // And back to "All hotels" drops the filter again.
    fireEvent.change(screen.getByLabelText("Hotel"), { target: { value: "" } });
    expect(mockWorkRequests).toHaveBeenLastCalledWith(
      expect.objectContaining({ hotel_id: undefined }),
    );
  });
});

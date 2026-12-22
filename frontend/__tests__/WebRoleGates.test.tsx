import { render, screen } from "@testing-library/react";
import { useAuthStore } from "@/stores/auth";
import type { AuthUser, Role } from "@/lib/types";
import i18n from "@/lib/i18n";

/**
 * C11, 2026-12-20 full-traversal audit: the web served management screens to
 * staff by direct URL -- /hotels (every hotel's address and manager ids) and
 * /requests to workers (WSTAFF-3, WSTAFF-4), /rooms to checkers, managers and
 * RMs (WSTAFF-14, WM-14, RM-NAV-1). Each page now gates on role, and the
 * gated page never mounts, so it fetches nothing either.
 */
jest.mock("@/hooks/useHotels", () => ({
  useHotels: jest.fn(() => ({ hotels: [], items: [], isLoading: false, error: null, hasNext: false })),
  useHotel: jest.fn(() => ({ data: undefined, isLoading: true })),
}));
jest.mock("@/hooks/useWorkRequests", () => ({
  useWorkRequests: jest.fn(() => ({ items: [], requests: [], isLoading: false, error: null, hasNext: false })),
  useWorkRequest: jest.fn(() => ({ data: undefined, isLoading: true })),
}));
jest.mock("next/navigation", () => ({
  useParams: () => ({ id: "x1" }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}));

import HotelsPage from "@/app/(protected)/hotels/page";
import WorkRequestsPage from "@/app/(protected)/requests/page";
import RoomsPage from "@/app/(protected)/rooms/page";

const FORBIDDEN = "You do not have access to this.";
const signIn = (role: Role) =>
  useAuthStore.setState({
    user: { id: "u1", email: "u@x.de", first_name: "U", last_name: "X", role } as AuthUser,
    status: "authenticated",
  });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("web pages gate on role (C11)", () => {
  it.each([
    ["/hotels", HotelsPage, "worker"],
    ["/requests", WorkRequestsPage, "worker"],
    ["/requests", WorkRequestsPage, "checker"],
    ["/rooms", RoomsPage, "checker"],
    ["/rooms", RoomsPage, "manager"],
    ["/rooms", RoomsPage, "regional_manager"],
  ] as const)("%s refuses a %s", (_path, Page, role) => {
    signIn(role as Role);
    render(<Page />);
    expect(screen.getByText(FORBIDDEN)).toBeInTheDocument();
  });

  it.each([
    ["/hotels", HotelsPage, "manager"],
    ["/hotels", HotelsPage, "regional_manager"],
    ["/hotels", HotelsPage, "checker"],
    ["/requests", WorkRequestsPage, "manager"],
    ["/requests", WorkRequestsPage, "regional_manager"],
  ] as const)("%s still opens for a %s", (_path, Page, role) => {
    signIn(role as Role);
    render(<Page />);
    expect(screen.queryByText(FORBIDDEN)).toBeNull();
  });
});

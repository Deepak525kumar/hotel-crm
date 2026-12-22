import { render, screen } from "@testing-library/react";
import { useAuthStore } from "@/stores/auth";
import type { AuthUser, Role } from "@/lib/types";
import i18n from "@/lib/i18n";

/**
 * WSTAFF-5, 2026-12-20 audit: a checker opening History and clicking Details on
 * a scored row was sent to /assignments/<id>, which the API answers 403 to a
 * checker (self-scoped: only the worker on that shift may read it). The link is
 * now rendered only for the management roles, who are hotel- or admin-scoped on
 * that endpoint. Checkers get no Details action rather than a dead one.
 */
jest.mock("@/lib/api", () => ({ qualityApi: {}, housekeepingApi: {} }));
jest.mock("@/components/rooms/LiveRoomBoard", () => ({ LiveRoomBoard: () => null }));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/inspections",
}));
jest.mock("@/hooks/useMyInspections", () => ({
  useMyInspections: () => ({
    checks: [
      {
        id: "c1",
        assignment_id: "a-42",
        created_at: "2026-12-20T09:00:00Z",
        room_number: "204",
        score: 88,
        rework_required: false,
        rework_completed_at: null,
        photo_count: 0,
        worker: { first_name: "Ada", last_name: "Beispiel" },
        hotel: { name: "Hotel Alder" },
      },
    ],
    pagination: { total: 1, total_pages: 1 },
    isLoading: false,
    error: null,
  }),
}));

import InspectionsPage from "@/app/(protected)/inspections/page";

const signIn = (role: Role) =>
  useAuthStore.setState({
    user: { id: "u1", email: "u@x.de", first_name: "U", last_name: "X", role } as AuthUser,
    status: "authenticated",
  });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

it("a checker gets no Details link into /assignments (a dead end for them)", () => {
  signIn("checker");
  render(<InspectionsPage />);
  expect(screen.getByText("204")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Details" })).not.toBeInTheDocument();
  expect(document.querySelector('a[href="/assignments/a-42"]')).toBeNull();
});

it.each(["manager", "regional_manager", "admin"] as const)(
  "%s keeps the Details link to the assignment",
  (role) => {
    signIn(role);
    render(<InspectionsPage />);
    expect(screen.getByRole("link", { name: "Details" })).toHaveAttribute("href", "/assignments/a-42");
  },
);

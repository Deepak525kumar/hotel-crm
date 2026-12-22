/**
 * The sidebar marks one entry as the current page, the most specific match.
 * When "Deletion requests" (/users/deletion-requests) arrived beside "Users"
 * (/users) on 2026-12-23 (A3), a plain prefix match lit both at once.
 */
import "@/lib/i18n";
import { render, screen } from "@testing-library/react";
import { SidebarNav } from "@/components/layout/SidebarNav";

let mockPath = "/users/deletion-requests";
jest.mock("next/navigation", () => ({ usePathname: () => mockPath }));
jest.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "u1", role: "manager" } }),
}));
jest.mock("@/hooks/useMyOnboarding", () => ({
  useMyOnboarding: () => ({ phase: "active", needsAttention: false }),
}));
jest.mock("@/hooks/useOnboardingLockout", () => ({
  useOnboardingLockout: () => ({ isPathAllowed: () => true }),
}));

function current() {
  return Array.from(document.querySelectorAll('a[aria-current="page"]')).map((a) =>
    a.getAttribute("href"),
  );
}

describe("SidebarNav current page", () => {
  it("lights only Deletion requests on its own page, not Users too", () => {
    mockPath = "/users/deletion-requests";
    render(<SidebarNav />);
    expect(current()).toEqual(["/users/deletion-requests"]);
  });

  it("still lights Users on a user's detail page", () => {
    mockPath = "/users/abc123";
    render(<SidebarNav />);
    expect(current()).toEqual(["/users"]);
    expect(screen.getAllByRole("link").length).toBeGreaterThan(1);
  });
});

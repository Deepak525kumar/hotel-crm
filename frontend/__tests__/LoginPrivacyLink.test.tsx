/**
 * A2 (owner D1, 2026-12-23): the public privacy policy is linked from the
 * sign-in page, so it is reachable without an account.
 */
import "@/lib/i18n";
import { render, screen } from "@testing-library/react";
import LoginPage from "@/app/login/page";

jest.mock("next/navigation", () => ({ useRouter: () => ({ replace: jest.fn(), push: jest.fn() }) }));
jest.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ login: jest.fn(), status: "unauthenticated" }),
}));

describe("login page privacy link", () => {
  it("links to /privacy", () => {
    render(<LoginPage />);
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/privacy");
  });
});

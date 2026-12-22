/**
 * A2 (owner D1, approved 2026-12-23): the public privacy page the apps and the
 * store listings link to. It must render with no signed-in user, name the
 * controller, carry no placeholder brackets (the v1 consent notice shipped
 * "[Name / Funktion]", F-001), and never promise erasure on account closure:
 * closing an account is a soft-delete (D21; owner's Q3 answer).
 */
import { render, screen } from "@testing-library/react";
import PrivacyPage from "@/app/privacy/page";

describe("public privacy page", () => {
  it("renders German and English with the controller's contact details", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("heading", { name: "Datenschutzerklärung" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Privacy policy" })).toBeInTheDocument();
    expect(screen.getAllByText("E-Mail: info@deepcleaninghub.com")).toHaveLength(2);
    expect(screen.getByText(/Only the German version is legally binding/)).toBeInTheDocument();
  });

  it("has no placeholder brackets anywhere", () => {
    const { container } = render(<PrivacyPage />);
    expect(container.textContent).not.toMatch(/[[\]]/);
  });

  it("says closing an account does not delete data immediately, in both languages", () => {
    const { container } = render(<PrivacyPage />);
    const text = container.textContent ?? "";
    expect(text).toContain("Ihre Daten werden dadurch nicht sofort gelöscht");
    expect(text).toContain("This does not delete your data immediately");
  });
});

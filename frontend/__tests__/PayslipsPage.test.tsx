import { render, screen } from "@testing-library/react";
import PayslipsPage from "@/app/(protected)/payslips/page";
import { useAllPayslipRequests } from "@/hooks/usePayslipRequests";
import { useAuthStore } from "@/stores/auth";
import type { AuthUser, PayslipRequest } from "@/lib/types";
// Side-effect import: initialises i18next so t() resolves real copy.
import i18n from "@/lib/i18n";

/**
 * C4, 2026-12-20 full-traversal audit: each payslip request was listed under
 * "View Worker" (the page's own comment said it wanted the name but the API
 * did not send one), with an English status in every language. The list now
 * carries worker_name, and the status is translated.
 */
jest.mock("@/hooks/usePayslipRequests", () => ({ useAllPayslipRequests: jest.fn() }));
const mockRequests = useAllPayslipRequests as jest.Mock;

const row = (overrides: Partial<PayslipRequest> = {}): PayslipRequest =>
  ({
    id: "p1",
    worker_id: "cmxv12u7k003l13n8s6wkfqjm",
    worker_name: "Anna Braun",
    period_start: "2026-11-01",
    period_end: "2026-11-30",
    status: "REQUESTED",
    fulfilled_by_id: null,
    fulfilled_at: null,
    escalated_at: null,
    created_at: "2026-12-01T09:00:00.000Z",
    updated_at: "2026-12-01T09:00:00.000Z",
    ...overrides,
  }) as PayslipRequest;

beforeEach(() => {
  useAuthStore.setState({
    user: { id: "m1", email: "m@x.de", first_name: "Mona", last_name: "B", role: "manager" } as AuthUser,
    status: "authenticated",
  });
  mockRequests.mockReturnValue({ items: [row()], isLoading: false, error: null, hasNext: false });
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe("payslip requests page", () => {
  it("names the worker instead of a generic link label", async () => {
    await i18n.changeLanguage("en");
    render(<PayslipsPage />);
    expect(screen.getByText("Anna Braun")).toBeInTheDocument();
    expect(screen.queryByText("View Worker")).toBeNull();
  });

  it("shows the status in the user's language", async () => {
    await i18n.changeLanguage("de");
    render(<PayslipsPage />);
    expect(screen.getAllByText("Angefragt").length).toBeGreaterThan(0);
  });
});

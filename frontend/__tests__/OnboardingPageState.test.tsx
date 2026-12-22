import { render, screen } from "@testing-library/react";
import MyOnboardingPage from "@/app/(protected)/onboarding/page";
import "@/lib/i18n";

/**
 * WSTAFF-6 (2026-12-20 traversal): an ACTIVE worker's /onboarding said "Your
 * onboarding is complete" and, below it, "Please upload all required
 * documents" with Upload buttons; someone under review was told the same.
 * One instruction per state, and the list is locked once submitted.
 */
let record: Record<string, unknown> = {};
jest.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "w1", role: "worker" } }) }));
jest.mock("@/hooks/useEmployment", () => ({ useEmploymentRecord: () => ({ data: record, isLoading: false, error: null, mutate: jest.fn() }) }));
jest.mock("@/hooks/useMyOnboarding", () => ({ useMyOnboarding: () => ({ label: "x", description: "", tone: "neutral" }) }));
jest.mock("@/hooks/useContract", () => ({ useWorkerContract: () => ({ data: null }) }));
jest.mock("@/components/onboarding/MyContractCard", () => ({ MyContractCard: () => null }));
jest.mock("@/components/onboarding/DocumentUploadList", () => ({
  DocumentUploadList: ({ disabled }: { disabled?: boolean }) => <div data-testid="doc-list">{disabled ? "locked" : "open"}</div>,
}));

const base = { employee_id: "e1", work_permit_required: false, employment_cycle: 1, submitted_for_review_at: null };
const UPLOAD = /Please upload all required documents/;

it("ACTIVE: says complete, never asks to upload, and the list is locked", () => {
  record = { ...base, status: "ACTIVE", submitted_for_review_at: "2026-11-01T10:00:00Z" };
  render(<MyOnboardingPage />);
  expect(screen.getByText(/Your onboarding is complete/)).toBeInTheDocument();
  expect(screen.queryByText(UPLOAD)).toBeNull();
  expect(screen.getByTestId("doc-list")).toHaveTextContent("locked");
});

it("under review: says so, never asks to upload, and the list is locked", () => {
  record = { ...base, status: "PENDING", submitted_for_review_at: "2026-12-19T10:00:00Z" };
  render(<MyOnboardingPage />);
  expect(screen.getByText(/under review/)).toBeInTheDocument();
  expect(screen.queryByText(UPLOAD)).toBeNull();
  expect(screen.getByTestId("doc-list")).toHaveTextContent("locked");
});

it("not yet submitted: asks to upload, and the list is open", () => {
  record = { ...base, status: "PENDING" };
  render(<MyOnboardingPage />);
  expect(screen.getByText(UPLOAD)).toBeInTheDocument();
  expect(screen.getByTestId("doc-list")).toHaveTextContent("open");
});

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SWRConfig } from "swr";
import { useAuthStore } from "@/stores/auth";
import type { AuthUser, DeletionRequest, Role } from "@/lib/types";
import i18n from "@/lib/i18n";

/**
 * A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23: the deletion-requests
 * page lists open account-deletion requests and completes them. The gate
 * lists admin, manager and regional_manager explicitly; a worker is refused.
 */
jest.mock("@/lib/api", () => ({
  usersApi: {
    deletionRequests: jest.fn(),
    completeDeletion: jest.fn(),
  },
}));

import { usersApi } from "@/lib/api";
import DeletionRequestsPage from "@/app/(protected)/users/deletion-requests/page";

const deletionRequests = usersApi.deletionRequests as jest.Mock;
const completeDeletion = usersApi.completeDeletion as jest.Mock;

const REQUEST: DeletionRequest = {
  id: "r1",
  status: "REQUESTED",
  reason: null,
  created_at: "2026-12-20T09:00:00.000Z",
  completed_at: null,
  user: { id: "u9", name: "Anna Keller", role: "worker", email: "anna@example.de" },
};

const FORBIDDEN = "You do not have access to this.";

const signIn = (role: Role) =>
  useAuthStore.setState({
    user: { id: "u1", email: "u@x.de", first_name: "U", last_name: "X", role } as AuthUser,
    status: "authenticated",
  });

// A fresh cache per render, so SWR state from one test cannot leak into the next.
const renderPage = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <DeletionRequestsPage />
    </SWRConfig>,
  );

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  deletionRequests.mockReset();
  completeDeletion.mockReset();
});

describe("DeletionRequestsPage", () => {
  it("renders each open request with its name and request date", async () => {
    signIn("manager");
    deletionRequests.mockResolvedValue([REQUEST]);

    renderPage();

    expect(await screen.findByText("Anna Keller")).toBeInTheDocument();
    expect(screen.getByText("anna@example.de")).toBeInTheDocument();
    expect(screen.getByText(/Asked on/)).toBeInTheDocument();
    expect(deletionRequests).toHaveBeenCalledTimes(1);
  });

  it("completes a request after confirmation and refetches the list", async () => {
    const user = userEvent.setup();
    signIn("admin");
    deletionRequests
      .mockResolvedValueOnce([REQUEST])
      .mockResolvedValueOnce([]);
    completeDeletion.mockResolvedValue({ ...REQUEST, status: "COMPLETED" });

    renderPage();
    await screen.findByText("Anna Keller");

    await user.click(screen.getByRole("button", { name: "Complete deletion" }));
    // The confirmation names the person; nothing is sent until it is confirmed.
    expect(
      await screen.findByText("Delete the account of Anna Keller? This cannot be undone in the app."),
    ).toBeInTheDocument();
    expect(completeDeletion).not.toHaveBeenCalled();

    // Two buttons carry the label now: the row's and the dialog's. The dialog's
    // is rendered last, so take that one.
    const buttons = screen.getAllByRole("button", { name: "Complete deletion" });
    await user.click(buttons[buttons.length - 1]);

    await waitFor(() => expect(completeDeletion).toHaveBeenCalledWith("r1"));
    await waitFor(() => expect(deletionRequests).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Account deleted/)).toBeInTheDocument();
  });

  it("shows the empty state when no request is open", async () => {
    signIn("regional_manager");
    deletionRequests.mockResolvedValue([]);

    renderPage();

    expect(
      await screen.findByText("No one has asked to delete their account."),
    ).toBeInTheDocument();
  });

  it("shows the forbidden state to a worker and never fetches", () => {
    signIn("worker");
    deletionRequests.mockResolvedValue([REQUEST]);

    renderPage();

    expect(screen.getByText(FORBIDDEN)).toBeInTheDocument();
    expect(deletionRequests).not.toHaveBeenCalled();
  });

  it("opens for a regional_manager", async () => {
    signIn("regional_manager");
    deletionRequests.mockResolvedValue([REQUEST]);

    renderPage();

    const table = await screen.findByRole("table", { name: "Deletion requests" });
    expect(within(table).getByText("Anna Keller")).toBeInTheDocument();
    expect(screen.queryByText(FORBIDDEN)).toBeNull();
  });
});

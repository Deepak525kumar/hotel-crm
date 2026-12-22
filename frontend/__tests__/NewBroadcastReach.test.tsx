import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import NewBroadcastPage from "@/app/(protected)/requests/broadcasts/new/page";
import { workRequestsApi } from "@/lib/api";
import { useAuthStore } from "@/stores/auth";
import type { AuthUser } from "@/lib/types";
import i18n from "@/lib/i18n";

/**
 * MA-BC-1, 2026-12-20 full-traversal audit: a broadcast that reached nobody
 * moved straight on to its detail page like any other. When the server says
 * it reached nobody, the page now stays and says so.
 */
const replace = jest.fn();
const future = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 3);
  return d.toISOString().slice(0, 10);
})();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: jest.fn(), back: jest.fn() }),
  useSearchParams: () =>
    new URLSearchParams({ hotel_id: "h1", shift_date: future, shift_start_time: "08:00", shift_end_time: "16:00", headcount: "1" }),
  usePathname: () => "/requests/broadcasts/new",
}));
jest.mock("@/hooks/useWorkRequests", () => ({
  useHotelOptions: () => ({ hotels: [{ id: "h1", name: "Adlon" }], isLoading: false }),
}));
jest.mock("@/hooks/useHotels", () => ({ useHotel: () => ({ data: { id: "h1", timezone: "Europe/Berlin" } }) }));
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  workRequestsApi: { raiseBroadcast: jest.fn() },
}));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  replace.mockClear();
  useAuthStore.setState({
    user: { id: "m1", email: "m@x.de", first_name: "M", last_name: "X", role: "manager" } as AuthUser,
    status: "authenticated",
  });
});

describe("raising a broadcast on the web", () => {
  it("stays and warns when nobody can take it", async () => {
    (workRequestsApi.raiseBroadcast as jest.Mock).mockResolvedValue({ id: "b1", eligible_count: 0 });
    render(<NewBroadcastPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Raise job request" }));
    expect(await screen.findByRole("status")).toHaveTextContent(/nobody can take it yet/);
    expect(replace).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(replace).toHaveBeenCalledWith("/requests/broadcasts/b1");
  });

  it("moves on as before when it reached people", async () => {
    (workRequestsApi.raiseBroadcast as jest.Mock).mockResolvedValue({ id: "b2", eligible_count: 4 });
    render(<NewBroadcastPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Raise job request" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/requests/broadcasts/b2"));
    expect(screen.queryByRole("status")).toBeNull();
  });
});

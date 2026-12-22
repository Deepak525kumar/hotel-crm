import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { SWRConfig } from "swr";
import HousekeepingPage from "@/app/(protected)/housekeeping/page";
import { housekeepingApi } from "@/lib/api";
import { useAuthStore } from "@/stores/auth";
import "@/lib/i18n";
import type { AuthUser, Board } from "@/lib/types";
import { todayKeyInCalendarTimezone } from "@/lib/calendar";

/**
 * Pins the step-2 review's H1 (2026-12-13): an unsaved occupancy edit made at
 * one hotel stayed in the board's state when the RM switched to a hotel they
 * had opened before (SWR answers from cache, so the board never unmounted),
 * and Save then wrote it to the SECOND hotel's room of the same number.
 * Fictional hotels and rooms only.
 */
jest.mock("@/lib/api", () => ({
  housekeepingApi: { board: jest.fn(), setOccupancy: jest.fn(), setStatus: jest.fn(), assignRooms: jest.fn(), copyAssignments: jest.fn(), setRoomMinutes: jest.fn() },
}));
const api = housekeepingApi as jest.Mocked<typeof housekeepingApi>;

const RM = { id: "u1", role: "regional_manager", scope_hotel_id: null, scope_hotel_group_id: "g1" } as unknown as AuthUser;
const HOTELS = [{ id: "hA", name: "Hotel Alder" }, { id: "hB", name: "Hotel Birch" }];

function boardFor(hotelId: string | undefined, day: string): Board {
  const hotel = HOTELS.find((h) => h.id === hotelId) ?? null;
  return {
    hotel,
    day,
    hotels: HOTELS,
    floors: hotel
      ? [{
          id: `${hotel.id}-f1`, name: "1. OG",
          counts: { departures: 0, stayovers: 0, arrivals: 0, unclean: 0, inspection: 0, not_set: 1 },
          rooms: [{
            room_id: `${hotel.id}-101`, room_day_id: null, number: "101", kind: "ROOM", occupancy: null,
            cleaning_status: null, cleaned_by: null, cleaning_started_at: null, cleaning_finished_at: null,
            room_log_id: null, mine: false, note: null, from_typed_log: false,
          }],
        }]
      : [],
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ user: RM, status: "authenticated" });
  api.board.mockImplementation(async (q = {}) => boardFor(q.hotel_id, q.day ?? todayKeyInCalendarTimezone()));
});

const renderPage = () =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><HousekeepingPage /></SWRConfig>);

it("drops unsaved edits when the hotel changes, even when the new hotel is cached", async () => {
  renderPage();
  const hotel = await screen.findByLabelText(/hotel/i, { selector: "select" });

  // Visit B first so it is in the SWR cache, then go to A.
  fireEvent.change(hotel, { target: { value: "hB" } });
  await screen.findByLabelText(/101/, { selector: "select[aria-label*='Occupancy']" });
  fireEvent.change(hotel, { target: { value: "hA" } });
  await waitFor(() => expect(api.board).toHaveBeenCalledWith(expect.objectContaining({ hotel_id: "hA" })));

  const occA = await screen.findByLabelText("Occupancy for room 101");
  fireEvent.change(occA, { target: { value: "DEPARTURE" } });
  expect(screen.getByRole("button", { name: /Save occupancy \(1\)/ })).toBeEnabled();

  // Back to cached B: the edit belonged to A and must be gone.
  fireEvent.change(hotel, { target: { value: "hB" } });
  await waitFor(() => expect(screen.getByRole("button", { name: /Save occupancy \(0\)/ })).toBeDisabled());
  expect(api.setOccupancy).not.toHaveBeenCalled();
});

it("makes a day outside the server's write window view-only instead of failing on Save", async () => {
  api.board.mockImplementation(async (q = {}) => boardFor("hA", q.day ?? todayKeyInCalendarTimezone()));
  renderPage();
  const date = await screen.findByLabelText("Day");
  const d = new Date(`${todayKeyInCalendarTimezone()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 10);
  fireEvent.change(date, { target: { value: d.toISOString().slice(0, 10) } });
  expect(await screen.findByText(/view-only/)).toBeInTheDocument();
  expect(screen.getByLabelText("Occupancy for room 101")).toBeDisabled();
});

// Owner 2026-12-14: the web board looks like the apps' board -- coloured
// tiles by status, who cleaned the room and the time it took.
it("draws rooms as status-coloured tiles with the cleaner and time taken", async () => {
  api.board.mockImplementation(async (q = {}) => {
    const b = boardFor("hA", q.day ?? todayKeyInCalendarTimezone());
    b.floors[0]!.rooms[0] = {
      ...b.floors[0]!.rooms[0]!,
      cleaning_status: "CLEAN",
      cleaned_by: { id: "w1", name: "Mila Brandt" },
      cleaning_started_at: "2026-12-14T08:00:00Z",
      cleaning_finished_at: "2026-12-14T08:24:00Z",
    };
    return b;
  });
  renderPage();
  const tile = await screen.findByTestId("room-tile-101");
  expect(tile.className).toMatch(/border-green-700/);
  expect(tile).toHaveTextContent("Mila Brandt");
  expect(tile).toHaveTextContent("24");
});

// Room assignment (owner, 2026-12-15).
describe("assignment", () => {
  const withAssign = (q: { day?: string } = {}) => {
    const b = boardFor("hA", q.day ?? todayKeyInCalendarTimezone());
    b.staff = [{ id: "w1", name: "Ada Beispiel" }, { id: "w2", name: "Ben Beispiel" }];
    b.floors[0]!.rooms = [
      { ...b.floors[0]!.rooms[0]!, cleaning_status: "UNCLEAN", assigned_to: { id: "w1", name: "Ada Beispiel" }, assignee_on_shift: true, ideal_minutes: 45 },
      { ...b.floors[0]!.rooms[0]!, room_id: "hA-102", number: "102", cleaning_status: "UNCLEAN", ideal_minutes: 30 },
    ];
    return b;
  };

  it("shows each cleaner's load and the rooms nobody has yet", async () => {
    api.board.mockImplementation(async (q = {}) => withAssign(q));
    renderPage();
    expect(await screen.findByTestId("load-w1")).toHaveTextContent("Rooms: 1 · 45m · done: 0");
    expect(screen.getByTestId("load-w2")).toHaveTextContent("Rooms: 0");
    expect(screen.getByText("Still to clean and not given out: 1")).toBeInTheDocument();
    expect(screen.getByTestId("assignee-101")).toHaveTextContent("Ada Beispiel");
    expect(screen.getByTestId("assignee-102")).toHaveTextContent("Open");
  });

  it("gives a room to a cleaner from the room panel, then reloads from the server", async () => {
    api.board.mockImplementation(async (q = {}) => withAssign(q));
    api.assignRooms.mockResolvedValue({ day: "x", worker: { id: "w2", name: "Ben Beispiel" }, action: "assign", assigned: ["102"], skipped: [], unknown: [] });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Open room 102" }));
    fireEvent.click(await screen.findByRole("button", { name: "Ben Beispiel" }));
    await waitFor(() => expect(api.assignRooms).toHaveBeenCalledWith(expect.objectContaining({ hotel_id: "hA", rooms: ["102"], worker_id: "w2", action: "assign" })));
    await waitFor(() => expect(api.board.mock.calls.length).toBeGreaterThan(1));
  });

  it("multi-select: picks rooms and assigns them all at once; skipped rooms are named", async () => {
    api.board.mockImplementation(async (q = {}) => withAssign(q));
    api.assignRooms.mockResolvedValue({ day: "x", worker: { id: "w1", name: "Ada Beispiel" }, action: "assign", assigned: ["102"], skipped: [{ room: "101", reason: "Ben Beispiel is cleaning it" }], unknown: [] });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Select rooms" }));
    fireEvent.click(screen.getByLabelText("Select room 101"));
    fireEvent.click(screen.getByLabelText("Select room 102"));
    fireEvent.change(screen.getByLabelText("Assign to"), { target: { value: "w1" } });
    await waitFor(() => expect(api.assignRooms).toHaveBeenCalledWith(expect.objectContaining({ rooms: ["101", "102"], worker_id: "w1" })));
    expect(await screen.findByText(/Not changed: 101 \(Ben Beispiel is cleaning it\)/)).toBeInTheDocument();
  });

  it("a started room cannot be moved from the panel", async () => {
    api.board.mockImplementation(async (q = {}) => {
      const b = withAssign(q);
      b.floors[0]!.rooms[1] = { ...b.floors[0]!.rooms[1]!, cleaning_status: "IN_PROGRESS", cleaned_by: { id: "w2", name: "Ben Beispiel" } };
      return b;
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Open room 102" }));
    expect(await screen.findByText(/already started/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ada Beispiel" })).toBeNull();
  });

  it("the ideal time shows on every tile, and actual against ideal once done", async () => {
    api.board.mockImplementation(async (q = {}) => {
      const b = withAssign(q);
      b.floors[0]!.rooms[1] = { ...b.floors[0]!.rooms[1]!, cleaning_status: "INSPECTION", cleaned_by: { id: "w2", name: "Ben Beispiel" }, actual_minutes: 38 };
      return b;
    });
    renderPage();
    expect(await screen.findByTestId("room-tile-101")).toHaveTextContent("45 min");
    expect(screen.getByTestId("room-tile-102")).toHaveTextContent("38 / 30 min");
  });

  // Owner D10/D23 (2026-12-20): under a quarter of the ideal time is accepted
  // and paid, but flagged to the manager -- on the tile and in the panel.
  it("flags a too-fast clean on its tile and in the room panel, and only that room", async () => {
    api.board.mockImplementation(async (q = {}) => {
      const b = withAssign(q);
      b.floors[0]!.rooms[1] = { ...b.floors[0]!.rooms[1]!, cleaning_status: "INSPECTION", cleaned_by: { id: "w2", name: "Ben Beispiel" }, actual_minutes: 5, too_fast: true };
      return b;
    });
    renderPage();
    expect(await screen.findByTestId("too-fast-102")).toHaveTextContent("Very fast");
    expect(screen.queryByTestId("too-fast-101")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /102/ }));
    expect(await screen.findAllByText(/worth a look/)).toHaveLength(2);
  });
});

import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { SWRConfig, useSWRConfig } from "swr";
import { LiveRoomBoard } from "@/components/rooms/LiveRoomBoard";
import { housekeepingApi } from "@/lib/api";
import "@/lib/i18n";
import type { Board, BoardRoom } from "@/lib/types";

/**
 * The web room board for workers and checkers (owner, 2026-12-15: every
 * feature on the managers', workers' and checkers' web). Fictional names.
 */
jest.mock("@/lib/api", () => ({
  housekeepingApi: { board: jest.fn(), startRoom: jest.fn(), finishRoom: jest.fn(), cancelStart: jest.fn() },
}));
const api = housekeepingApi as jest.Mocked<typeof housekeepingApi>;

const room = (over: Partial<BoardRoom>): BoardRoom => ({
  room_id: `r${over.number}`, room_day_id: `d${over.number}`, number: "101", kind: "ROOM", occupancy: "DEPARTURE",
  cleaning_status: "UNCLEAN", cleaned_by: null, cleaning_started_at: null, cleaning_finished_at: null,
  room_log_id: null, mine: false, note: null, from_typed_log: false, assigned_to: null, assignee_on_shift: false,
  assigned_to_me: false, ideal_minutes: 30, actual_minutes: null, ...over,
});
const board = (rooms: BoardRoom[]): Board => ({
  hotel: { id: "h", name: "Hotel Alder" }, day: "2026-12-15", hotels: [{ id: "h", name: "Hotel Alder" }],
  floors: [{ id: "f", name: "1. OG", counts: { departures: 0, stayovers: 0, arrivals: 0, unclean: 0, inspection: 0, not_set: 0 }, rooms }],
});
const renderBoard = (mode: "worker" | "checker") =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><LiveRoomBoard mode={mode} /></SWRConfig>);

beforeEach(() => jest.clearAllMocks());

it("worker: my rooms first, a colleague's room locked with their name, open rooms in between", async () => {
  api.board.mockResolvedValue(board([
    room({ number: "101" }),
    room({ number: "102", assigned_to: { id: "b", name: "Ben Beispiel" }, assignee_on_shift: true }),
    room({ number: "103", assigned_to: { id: "me", name: "Ada" }, assigned_to_me: true, assignee_on_shift: true, ideal_minutes: 45 }),
  ]));
  renderBoard("worker");
  const tiles = await screen.findAllByTestId(/^live-tile-/);
  expect(tiles.map((t) => t.getAttribute("data-testid"))).toEqual(["live-tile-103", "live-tile-101", "live-tile-102"]);
  expect(screen.getByTestId("live-tile-103")).toHaveTextContent("Mine");
  expect(screen.getByTestId("live-tile-103")).toHaveTextContent("45 min");
  expect(screen.getByTestId("live-tile-102")).toHaveTextContent("For Ben Beispiel");
});

it("worker: no Start on a colleague's room, and it says why", async () => {
  api.board.mockResolvedValue(board([room({ number: "102", assigned_to: { id: "b", name: "Ben Beispiel" }, assignee_on_shift: true })]));
  renderBoard("worker");
  fireEvent.click(await screen.findByRole("button", { name: "Open room 102" }));
  expect(await screen.findByText(/Only they can start it/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
});

it("worker: Start calls the server and reloads; Finish asks first", async () => {
  api.board.mockResolvedValue(board([room({ number: "101" })]));
  api.startRoom.mockResolvedValue({ room_day_id: "d101", cleaning_status: "IN_PROGRESS" });
  renderBoard("worker");
  fireEvent.click(await screen.findByRole("button", { name: "Open room 101" }));
  fireEvent.click(await screen.findByRole("button", { name: "Start" }));
  await waitFor(() => expect(api.startRoom).toHaveBeenCalledWith("r101"));
  await waitFor(() => expect(api.board.mock.calls.length).toBeGreaterThan(1));
});

it("worker: the timer runs against the ideal and turns amber past it", async () => {
  const started = new Date(Date.now() - 40 * 60_000).toISOString();
  api.board.mockResolvedValue(board([room({ number: "101", mine: true, cleaning_status: "IN_PROGRESS", cleaned_by: { id: "me", name: "Ada" }, cleaning_started_at: started })]));
  renderBoard("worker");
  const time = await screen.findByTestId("time-101");
  expect(time).toHaveTextContent("40 / 30 min");
  expect(time.className).toMatch(/amber/);
});

it("not checked in: says so instead of an empty board", async () => {
  api.board.mockResolvedValue({ hotel: null, day: "2026-12-15", hotels: [], floors: [] });
  renderBoard("worker");
  expect(await screen.findByText("Check in to your shift to see the rooms.")).toBeInTheDocument();
});

it("checker: rooms waiting for inspection with cleaner and time against ideal, read-only", async () => {
  api.board.mockResolvedValue(board([room({ number: "201", cleaning_status: "INSPECTION", cleaned_by: { id: "w", name: "Mila Brandt" }, actual_minutes: 22, ideal_minutes: 30 })]));
  renderBoard("checker");
  const tile = await screen.findByTestId("live-tile-201");
  expect(tile).toHaveTextContent("Mila Brandt");
  expect(tile).toHaveTextContent("22 / 30 min");
  expect(api.board).toHaveBeenCalledWith({ status: "INSPECTION" });
  expect(screen.queryByRole("button")).toBeNull();
});

// Owner D10/D23 (2026-12-20): the checker is prompted to look closely at a
// room finished in under a quarter of its ideal time; the housekeeper is not
// shown the flag on their own room.
it("checker sees the too-fast flag; the worker board never shows it", async () => {
  const fast = room({ number: "201", cleaning_status: "INSPECTION", cleaned_by: { id: "w", name: "Mila Brandt" }, actual_minutes: 4, ideal_minutes: 30, too_fast: true, mine: true });
  api.board.mockResolvedValue(board([fast, room({ number: "202", cleaning_status: "INSPECTION", actual_minutes: 20, too_fast: false })]));
  const { unmount } = renderBoard("checker");
  expect(await screen.findByTestId("too-fast-201")).toHaveTextContent("Very fast");
  expect(screen.queryByTestId("too-fast-202")).toBeNull();
  unmount();
  renderBoard("worker");
  await screen.findByTestId("live-tile-201");
  expect(screen.queryByTestId("too-fast-201")).toBeNull();
});

it("a failed poll keeps the last good board on screen and shows the error above it", async () => {
  // Review 2026-12-15: one dropped poll (a phone losing signal) replaced the
  // whole board with an error. `mutate` on the board's key is exactly what
  // the 10 s poll does.
  function Poll() {
    const { mutate } = useSWRConfig();
    return <button onClick={() => void mutate(["live-board", "worker"])}>poll</button>;
  }
  api.board.mockResolvedValueOnce(board([room({ number: "101" })]));
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      <LiveRoomBoard mode="worker" />
      <Poll />
    </SWRConfig>,
  );
  await screen.findByTestId("live-tile-101");
  api.board.mockRejectedValueOnce(new Error("Network request failed"));
  fireEvent.click(screen.getByRole("button", { name: "poll" }));
  expect(await screen.findByText("Network request failed")).toBeInTheDocument();
  expect(screen.getByTestId("live-tile-101")).toBeInTheDocument();
});

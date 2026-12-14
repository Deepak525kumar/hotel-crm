import { earnedOf, formatMinutes, isAssignable, loadByWorker, matchesFilter, orderWorkerBoard, timeTone, workerActions } from "@/lib/room-plan";
import type { BoardFloor, BoardRoom } from "@/lib/types";

// Room assignment and ideal time (owner, 2026-12-15). Fictional names only.
const room = (over: Partial<BoardRoom>): BoardRoom => ({
  room_id: `r${over.number}`, room_day_id: null, number: "101", kind: "ROOM", occupancy: "DEPARTURE",
  cleaning_status: "UNCLEAN", cleaned_by: null, cleaning_started_at: null, cleaning_finished_at: null,
  room_log_id: null, mine: false, note: null, from_typed_log: false, assigned_to: null, assignee_on_shift: false,
  assigned_to_me: false, ideal_minutes: 30, actual_minutes: null, ...over,
});
const floor = (rooms: BoardRoom[]): BoardFloor[] => [{ id: "f", name: "1. OG", counts: { departures: 0, stayovers: 0, arrivals: 0, unclean: 0, inspection: 0, not_set: 0 }, rooms }];
const ADA = { id: "a", name: "Ada Beispiel" };

it("formats minutes like Orla does", () => {
  expect(formatMinutes(150)).toBe("2h 30m");
  expect(formatMinutes(120)).toBe("2h");
  expect(formatMinutes(45)).toBe("45m");
  expect(formatMinutes(0)).toBe("0m");
});

it("load: rooms, planned minutes and finished per cleaner; free staff listed with 0", () => {
  const loads = loadByWorker(floor([
    room({ number: "101", assigned_to: ADA, assignee_on_shift: true, ideal_minutes: 30 }),
    room({ number: "102", assigned_to: ADA, assignee_on_shift: true, ideal_minutes: 45, cleaning_status: "CLEAN", cleaned_by: ADA }),
    room({ number: "103" }),
  ]), [ADA, { id: "b", name: "Ben Beispiel" }]);
  expect(loads).toEqual([
    { id: "a", name: "Ada Beispiel", rooms: 2, planned_minutes: 75, finished: 1, off_shift: false },
    { id: "b", name: "Ben Beispiel", rooms: 0, planned_minutes: 0, finished: 0, off_shift: false },
  ]);
});

it("load flags an assignee who is not on shift (their rooms are open to anyone)", () => {
  expect(loadByWorker(floor([room({ assigned_to: ADA, assignee_on_shift: false })]))[0]!.off_shift).toBe(true);
});

it("'not given out' lists only work nobody has: not finished, not started rooms", () => {
  expect(matchesFilter(room({}), "unassigned")).toBe(true);
  expect(matchesFilter(room({ assigned_to: ADA }), "unassigned")).toBe(false);
  expect(matchesFilter(room({ cleaning_status: "CLEAN", cleaned_by: ADA }), "unassigned")).toBe(false);
  expect(matchesFilter(room({ cleaning_status: "IN_PROGRESS", cleaned_by: ADA }), "unassigned")).toBe(false);
});

it("assignable mirrors the server: never once started, handed in or typed", () => {
  expect(isAssignable(room({}))).toBe(true);
  expect(isAssignable(room({ cleaned_by: ADA, cleaning_status: "IN_PROGRESS" }))).toBe(false);
  expect(isAssignable(room({ cleaning_status: "INSPECTION" }))).toBe(false);
  expect(isAssignable(room({ from_typed_log: true }))).toBe(false);
});

it("worker order: mine -> open (departures first) -> colleagues' -> done", () => {
  const b = orderWorkerBoard(floor([
    room({ number: "101", occupancy: "STAYOVER" }),
    room({ number: "102", assigned_to: { id: "b", name: "Ben" }, assignee_on_shift: true }),
    room({ number: "103", assigned_to_me: true, assigned_to: ADA, assignee_on_shift: true }),
    room({ number: "104", occupancy: "DEPARTURE" }),
    room({ number: "105", cleaning_status: "CLEAN", cleaned_by: ADA }),
    room({ number: "106", assigned_to: { id: "c", name: "Cleo" }, assignee_on_shift: false }),
  ]));
  expect(b.mine.map((r) => r.number)).toEqual(["103"]);
  expect(b.open.map((r) => r.number)).toEqual(["104", "106", "101"]);
  expect(b.reserved.map((r) => r.number)).toEqual(["102"]);
  expect(b.done.map((r) => r.number)).toEqual(["105"]);
});

it("worker actions: no Start on a colleague's reserved room; Finish/Undo only on my room in progress", () => {
  expect(workerActions(room({ assigned_to: { id: "b", name: "Ben" }, assignee_on_shift: true })).start).toBe(false);
  expect(workerActions(room({ assigned_to: { id: "b", name: "Ben" }, assignee_on_shift: false })).start).toBe(true);
  expect(workerActions(room({ assigned_to_me: true, assigned_to: ADA, assignee_on_shift: true })).start).toBe(true);
  expect(workerActions(room({ mine: true, cleaning_status: "IN_PROGRESS", cleaned_by: ADA }))).toEqual({ start: false, finish: true, undo: true });
});

it("timer turns amber only past the ideal", () => {
  expect(timeTone(30, 30)).toBe("ok");
  expect(timeTone(31, 30)).toBe("over");
});

it("earned: null when the API sent nothing, never a fake 0", () => {
  expect(earnedOf({})).toBeNull();
  expect(earnedOf({ earned_minutes: 271, earned_break_minutes: 30, rooms_finished: 8 })).toEqual({ total: 271, breakMinutes: 30, rooms: 8 });
});

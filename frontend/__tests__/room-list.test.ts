import { parseRoomList, MAX_RANGE } from "@/lib/room-list";

describe("parseRoomList", () => {
  it("expands floor lines with ranges and lists, keeping zero-padding", () => {
    const r = parseRoomList("1. OG: 101-103, 114\nEG: 001-002");
    expect(r.errors).toEqual([]);
    expect(r.rooms.map((x) => `${x.floor}|${x.number}`)).toEqual([
      "1. OG|101", "1. OG|102", "1. OG|103", "1. OG|114", "EG|001", "EG|002",
    ]);
  });

  it("accepts one room per line with ; , or tab, and skips blanks and comments", () => {
    const r = parseRoomList("# header\n\n2. OG;201\n2. OG,202\n2. OG\t203a");
    expect(r.errors).toEqual([]);
    expect(r.rooms.map((x) => x.number)).toEqual(["201", "202", "203a"]);
  });

  it("reports bad lines by number instead of guessing", () => {
    const r = parseRoomList(`ok: 1\n105\nX: 9-3\nY: 1-${MAX_RANGE + 1}`);
    expect(r.rooms).toHaveLength(1);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3, 4]);
  });
});

import { parseRoomList, MAX_RANGE, MAX_ROOMS, MAX_CHARS } from "@/lib/room-list";

const nums = (text: string) => parseRoomList(text).rooms.map((r) => r.number);
const codes = (text: string) => parseRoomList(text).errors.map((e) => e.code);

describe("parseRoomList", () => {
  it("expands floor lines with ranges and lists, keeping zero-padding", () => {
    const r = parseRoomList("1. OG: 101-103, 114\nEG: 001-002");
    expect(r.errors).toEqual([]);
    expect(r.rooms.map((x) => `${x.floor}|${x.number}`)).toEqual([
      "1. OG|101", "1. OG|102", "1. OG|103", "1. OG|114", "EG|001", "EG|002",
    ]);
  });

  it("accepts one room per line with ; , or tab, and skips blanks, comments and CRLF", () => {
    const r = parseRoomList("# header\r\n\r\n2. OG;201\r\n2. OG,202\n2. OG\t203a");
    expect(r.errors).toEqual([]);
    expect(r.rooms.map((x) => x.number)).toEqual(["201", "202", "203a"]);
  });

  // Each case below once produced junk rooms with no error (review 2026-12-13).
  it("reads a spaced or en-dash range as a range", () => {
    expect(nums("1. OG: 101 - 103")).toEqual(["101", "102", "103"]);
    expect(nums("1. OG: 101–102")).toEqual(["101", "102"]);
  });

  it("keeps a multi-word name as one room, but splits space-separated numbers", () => {
    expect(nums("EG: Lobby West, Bar")).toEqual(["Lobby West", "Bar"]);
    expect(nums("1. OG: 101 102 103")).toEqual(["101", "102", "103"]);
  });

  it("refuses an alphanumeric range instead of importing it literally", () => {
    expect(codes("EG: 1a-3a")).toEqual(["badRange"]);
  });

  it("takes the floor up to the last colon, and a ; row is never split at a colon", () => {
    expect(parseRoomList("Haus A: EG: 1-2").rooms).toEqual([{ floor: "Haus A: EG", number: "1" }, { floor: "Haus A: EG", number: "2" }]);
    expect(parseRoomList("1. OG;Lager 1:2").rooms).toEqual([{ floor: "1. OG", number: "Lager 1:2" }]);
  });

  it("leaves a dash in a floor name alone", () => {
    expect(parseRoomList("Haus A - EG: 1").rooms[0]!.floor).toBe("Haus A - EG");
  });

  it("keeps a repeated room once, and refuses one room on two floors", () => {
    expect(nums("1. OG: 101, 101\n1. OG;101")).toEqual(["101"]);
    const r = parseRoomList("1. OG: 101\n2. OG: 101");
    expect(r.errors).toEqual([expect.objectContaining({ line: 2, code: "twoFloors", params: { room: "101", first: "1. OG", second: "2. OG" } })]);
  });

  it("matches the server's caps instead of letting the import 400", () => {
    const big = Array.from({ length: 8 }, (_, i) => `F${i}: ${i * 1000 + 1}-${i * 1000 + MAX_RANGE}`).join("\n");
    const r = parseRoomList(big);
    expect(r.rooms).toHaveLength(MAX_ROOMS);
    expect(r.errors.at(-1)!.code).toBe("tooMany");
    expect(codes("x".repeat(MAX_CHARS + 1))).toEqual(["tooLong"]);
  });

  it("reports bad lines by number with a translatable code", () => {
    const r = parseRoomList(`ok: 1\n105\nX: 9-3\nY: 1-${MAX_RANGE + 1}`);
    expect(r.rooms).toHaveLength(1);
    expect(r.errors.map((e) => [e.line, e.code])).toEqual([[2, "format"], [3, "backwards"], [4, "rangeTooBig"]]);
  });
});

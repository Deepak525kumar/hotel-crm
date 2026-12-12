import i18n from "@/lib/i18n";
import { buildRoomPrompt } from "@/lib/room-prompt";

const t = i18n.t.bind(i18n) as unknown as (k: string, v?: Record<string, unknown>) => string;

describe("buildRoomPrompt (daily room reminder)", () => {
  it("offers 'same as yesterday' only where yesterday has something to copy", () => {
    const r = buildRoomPrompt(t, [
      { id: "a", name: "Hotel Alder", yesterday_set: true },
      { id: "b", name: "Hotel Birch", yesterday_set: false },
    ]);
    expect(r.text).toContain("Hotel Alder, Hotel Birch");
    expect(r.suggestions).toEqual([
      "Same occupancy as yesterday at Hotel Alder",
      "Set today's rooms at Hotel Alder",
      "Set today's rooms at Hotel Birch",
    ]);
  });

  it("names at most three hotels and caps the buttons at four", () => {
    const hotels = ["A", "B", "C", "D", "E"].map((n) => ({ id: n, name: `Hotel ${n}`, yesterday_set: true }));
    const r = buildRoomPrompt(t, hotels);
    expect(r.text).toContain("Hotel A, Hotel B, Hotel C and 2 more");
    expect(r.suggestions).toHaveLength(4);
  });
});

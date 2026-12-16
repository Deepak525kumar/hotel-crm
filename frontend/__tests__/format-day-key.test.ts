import { formatDayKey } from "@/lib/format";

/**
 * formatDayKey (2026-12-16): the assignments list and detail page showed no
 * shift day for calendar placements, only the confirmed timestamp. The day
 * comes from a Postgres DATE served as midnight UTC, which formatDate() would
 * render as the previous day anywhere west of Greenwich -- so these run with
 * a US Pacific clock, where App Review testers are.
 */
describe("formatDayKey", () => {
  const realTZ = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/Los_Angeles";
  });
  afterAll(() => {
    process.env.TZ = realTZ;
  });

  it("shows the calendar day of a midnight-UTC DATE, not the day before", () => {
    const out = formatDayKey("2027-02-10T00:00:00.000Z");
    expect(out).toMatch(/10/);
    expect(out).toMatch(/2027/);
    expect(out).not.toMatch(/\b9\b/);
  });

  it("accepts a bare YYYY-MM-DD", () => {
    expect(formatDayKey("2026-12-16")).toMatch(/16/);
  });

  it("returns a dash when there is no day", () => {
    expect(formatDayKey(null)).toBe("—");
    expect(formatDayKey(undefined)).toBe("—");
    expect(formatDayKey("not a date")).toBe("—");
  });
});

import fs from "fs";
import path from "path";
import { formatDateTimeLabel, formatDayLabel, formatMonthLabel, formatTimeLabel, intlLocale } from "@/lib/display-dates";

/**
 * Owner D14/D25 (2026-12-20): every date in Berlin time, in the user's
 * language, 24-hour, the year only when it is not this year. The traversal
 * found ~16 formats (review-consistency.md CR-1), including "12/20/26" from a
 * bare 'en' resolving to en-US and English month names under a German UI.
 */
const NOW = new Date("2026-12-23T10:00:00Z");

describe("display dates", () => {
  it("formats a day in the UI language, without the year in the current year", () => {
    expect(formatDayLabel("2026-12-20", "de", { now: NOW })).toBe("So., 20. Dez.");
    expect(formatDayLabel("2026-12-20", "en", { now: NOW })).toBe("Sun 20 Dec");
    expect(formatDayLabel("2027-02-10", "en", { now: NOW })).toBe("Wed, 10 Feb 2027");
  });

  it("matches the owner's example: weekday, day, month, year when not this year, 24-hour", () => {
    expect(formatDateTimeLabel("2026-12-20T13:30:00Z", "de", { weekday: true, now: new Date("2027-01-05T10:00:00Z") }))
      .toBe("So., 20. Dez. 2026, 14:30");
  });

  it("English is day-first and 24-hour, never en-US", () => {
    expect(intlLocale("en")).toBe("en-GB");
    expect(intlLocale("en-US")).toBe("en-GB");
    expect(formatDateTimeLabel("2026-12-20T13:30:00Z", "en", { now: NOW })).toBe("20 Dec, 14:30");
    expect(formatTimeLabel("2026-12-20T13:30:00Z", "en")).not.toMatch(/PM|AM/);
  });

  it("shows Berlin wall-clock, summer and winter, whatever the machine's zone", () => {
    expect(formatTimeLabel("2026-07-01T05:02:00Z", "en")).toBe("07:02");
    expect(formatTimeLabel("2026-12-20T23:30:00Z", "de")).toBe("00:30");
    // 23:30 UTC on New Year's Eve is already 1 January in Berlin.
    expect(formatDayLabel("2026-12-31T23:30:00Z", "en", { now: NOW })).toBe("Fri, 1 Jan 2027");
  });

  it("a day key never moves a day, and absent or unreadable values say so", () => {
    expect(formatDayLabel("2026-12-20", "en", { weekday: false, year: "always" })).toBe("20 Dec 2026");
    expect(formatMonthLabel("2026-12-01", "de")).toBe("Dezember 2026");
    expect(formatDayLabel(null, "en")).toBe("—");
    expect(formatDayLabel("garbage", "en")).toBe("garbage");
  });
});

/**
 * The guard. A bare toLocale*String() renders in the browser's locale and
 * zone; 'en-US' is month-first with AM/PM. Both are what D25 replaced, and
 * both creep back one screen at a time. Use lib/display-dates.ts.
 * "en-CA" is exempt: it is the YYYY-MM-DD idiom for computing a day key,
 * which nobody reads.
 */
const ROOT = path.resolve(__dirname, "..");
const REPO = path.resolve(ROOT, "..");
const BANNED = /\.toLocale(Date|Time)?String\(|["']en-US["']/;

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name === "__tests__" ? [] : sources(full);
    return /\.(ts|tsx)$/.test(e.name) ? [full] : [];
  });
}

it("no screen formats a date by hand", () => {
  const offenders = ["app", "components", "lib"]
    .flatMap((d) => sources(path.join(ROOT, d)))
    .filter((f) => !f.endsWith("display-dates.ts"))
    .flatMap((f) => fs.readFileSync(f, "utf8").split("\n").map((line, i) => ({ f, i, line })))
    .filter(({ line }) => BANNED.test(line) && !/["']en-CA["']/.test(line) && !line.trim().startsWith("*") && !line.trim().startsWith("//"))
    .map(({ f, i, line }) => `${path.relative(ROOT, f)}:${i + 1}: ${line.trim()}`);
  expect(offenders).toEqual([]);
});

it("the web, worker, checker and shared copies of the formatter are identical", () => {
  const web = fs.readFileSync(path.join(ROOT, "lib/display-dates.ts"), "utf8");
  for (const copy of ["mobile/worker-app/src/lib/display-dates.ts", "mobile/checker-app/src/lib/display-dates.ts", "mobile/shared/src/lib/display-dates.ts"]) {
    expect(fs.readFileSync(path.join(REPO, copy), "utf8")).toBe(web);
  }
});

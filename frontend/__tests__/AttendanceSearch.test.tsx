import { describe, it, expect } from "@jest/globals";
import { readFileSync } from "node:fs";
import { attendanceRange } from "@/lib/attendance-range";

/**
 * Search and filter tags on the web attendance list (2026-12-11), matching the
 * manager app. Asserted against the source for the structural properties --
 * WHERE filtering happens -- as AssignmentsSearch.test.tsx explains.
 */
const page = readFileSync("app/(protected)/attendance/page.tsx", "utf8");

describe("attendance search and tags", () => {
  it("sends search, range and still-checked-in to the SERVER", () => {
    // The list is paged: a client-side filter would see one page only.
    expect(page).toMatch(/useAttendance\(\{[\s\S]*?q:\s*q \|\| undefined/);
    expect(page).toMatch(/useAttendance\(\{[\s\S]*?open:\s*openOnly \? "true"/);
    expect(page).toMatch(/useAttendance\(\{[\s\S]*?\.\.\.\(span \?\? \{\}\)/);
    expect(page).not.toMatch(/records\.filter\(/);
  });

  it("debounces the search", () => {
    expect(page).toMatch(/useDebouncedValue\(search\.trim\(\), 300\)/);
  });

  it("returns to page 1 whenever a filter changes", () => {
    for (const setter of ["setSearch(e.target.value)", "setRange(value)", "setOpenOnly("]) {
      const at = page.indexOf(setter);
      expect(at).toBeGreaterThan(-1);
      expect(page.slice(at, at + 120)).toContain("setPage(1)");
    }
  });

  it("tags announce their state to screen readers", () => {
    expect(page).toContain("aria-pressed={pressed}");
  });
});

describe("attendanceRange", () => {
  it("all is no window, so nothing old disappears by default", () => {
    expect(attendanceRange("all", "2026-12-11")).toBeNull();
  });
  it("gives inclusive Berlin days", () => {
    expect(attendanceRange("today", "2026-12-11")).toEqual({ from: "2026-12-11", to: "2026-12-11" });
    expect(attendanceRange("week", "2026-03-03")).toEqual({ from: "2026-02-25", to: "2026-03-03" });
    expect(attendanceRange("month", "2026-12-11")).toEqual({ from: "2026-12-01", to: "2026-12-11" });
  });
});

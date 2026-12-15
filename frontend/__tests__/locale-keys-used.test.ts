import fs from "fs";
import path from "path";

/**
 * Every literal translation key a screen asks for must exist in that app's
 * catalogue. Owner report 2026-12-15: the new room board showed
 * "roomPlan.loadTitle", "roomPlan.filter.all"... instead of words, because
 * keys were used before they were written. locales.test.ts could not catch
 * it -- it only checks that the four catalogues agree with each other, and
 * they agreed perfectly on not having the key. The same scan then found two
 * older screens doing it (leaderboard description, rework notes field).
 *
 * `t("x") || "fallback"` is no protection: a missing key comes back as the
 * key itself, which is truthy, so the fallback never shows.
 *
 * Covers the web app and all three mobile apps (manager-app reads the shared
 * catalogue). Template keys (`t(\`a.${b}\`)`) are not checked here.
 */
const ROOT = path.resolve(__dirname, "../..");
const APPS: Array<{ name: string; dirs: string[]; catalogue: string }> = [
  { name: "frontend", dirs: ["frontend/app", "frontend/components", "frontend/lib", "frontend/hooks"], catalogue: "frontend/lib/i18n/locales/en.json" },
  { name: "worker-app", dirs: ["mobile/worker-app/src"], catalogue: "mobile/worker-app/src/lib/i18n/locales/en.json" },
  { name: "checker-app", dirs: ["mobile/checker-app/src"], catalogue: "mobile/checker-app/src/lib/i18n/locales/en.json" },
  { name: "manager-app", dirs: ["mobile/manager-app/src", "mobile/shared/src"], catalogue: "mobile/shared/src/lib/i18n/locales/en.json" },
];
const KEY = /\bt\(\s*["'`]([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)["'`]\s*([,)])/g;

function files(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name === "__tests__" ? [] : files(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

function has(cat: Record<string, unknown>, key: string): boolean {
  const walk = (k: string) => k.split(".").reduce<unknown>((n, part) => (n && typeof n === "object" ? (n as Record<string, unknown>)[part] : undefined), cat) !== undefined;
  return walk(key) || walk(`${key}_one`) || walk(`${key}_other`);
}

describe.each(APPS)("$name: every key a screen uses exists", ({ dirs, catalogue }) => {
  const catPath = path.join(ROOT, catalogue);
  // A wrong path must fail, not skip: a skipped guard reports green while
  // checking nothing (review 2026-12-15). The source dirs too, so a moved
  // folder cannot leave an app unscanned.
  it("has no missing keys", () => {
    expect(fs.existsSync(catPath)).toBe(true);
    for (const d of dirs) expect(fs.existsSync(path.join(ROOT, d))).toBe(true);
    const cat = JSON.parse(fs.readFileSync(catPath, "utf8"));
    const missing: string[] = [];
    for (const file of dirs.flatMap((d) => files(path.join(ROOT, d)))) {
      const src = fs.readFileSync(file, "utf8");
      for (const m of src.matchAll(KEY)) {
        const call = src.slice(m.index!, m.index! + 300).split(")")[0]!;
        if (has(cat, m[1]!) || call.includes("defaultValue")) continue;
        missing.push(`${m[1]} <- ${path.relative(ROOT, file)}`);
      }
    }
    expect(missing).toEqual([]);
  });
});

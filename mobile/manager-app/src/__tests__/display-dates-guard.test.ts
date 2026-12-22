import fs from 'fs';
import path from 'path';
import { describe, expect, it } from '@jest/globals';

/**
 * Owner D14/D25 (2026-12-20): every date in Berlin time, in the app
 * language, 24-hour, the year only when it is not this year -- through
 * display-dates.ts. The traversal found "12/20/26, 2:30 PM" (a hard-coded
 * 'en-US'), check-in times in the device's locale and zone (a bare
 * toLocaleTimeString()), and English month names under a German UI.
 * "en-CA" is exempt: it is the YYYY-MM-DD idiom for a day key nobody reads.
 */
const ROOT = path.resolve(__dirname, '../..');
const REPO = path.resolve(ROOT, '../..');
const BANNED = /\.toLocale(Date|Time)?String\(|["']en-US["']/;

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === '__tests__' ? [] : sources(full);
    return /\.(ts|tsx)$/.test(e.name) ? [full] : [];
  });
}

describe('dates on screen', () => {
  it('no screen formats a date by hand', () => {
    const offenders = [path.join(ROOT, "src"), path.join(ROOT, "../shared/src")]
      .flatMap(sources)
      .filter((f) => !f.endsWith('display-dates.ts'))
      .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').map((line, i) => ({ f, i, line })))
      .filter(({ line }) => BANNED.test(line) && !/["']en-CA["']/.test(line) && !line.trim().startsWith('*') && !line.trim().startsWith('//'))
      .map(({ f, i, line }) => `${path.relative(ROOT, f)}:${i + 1}: ${line.trim()}`);
    expect(offenders).toEqual([]);
  });

  it('the formatter is the same file as the web one', () => {
    const web = fs.readFileSync(path.join(REPO, 'frontend/lib/display-dates.ts'), 'utf8');
    const mine = path.join(ROOT, '../shared/src/lib/display-dates.ts');
    expect(fs.readFileSync(mine, 'utf8')).toBe(web);
  });
});

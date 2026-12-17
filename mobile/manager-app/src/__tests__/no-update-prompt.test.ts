import { describe, it, expect } from '@jest/globals';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/**
 * No in-app update prompt (owner, 2026-12-17).
 *
 * Every app used to poll daiwi's /install/api/latest on each foreground and
 * raise a non-dismissable "Please update to continue" alert. On 2026-12-17
 * 1.0.3 was promoted on daiwi and every installed app prompted, but the iOS
 * builds are ad-hoc signed for registered devices only, so most people were
 * told to update to a build they could not install. The owner's decision:
 * builds stay on daiwi and people update by going there; the apps never
 * prompt. This fails if any source file starts polling daiwi again.
 */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('no in-app update prompt', () => {
  it('no source file polls daiwi for a newer build', () => {
    const offenders = sources(join(__dirname, '..')).filter((f) =>
      /install\/api\/latest|UpdateChecker/.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});

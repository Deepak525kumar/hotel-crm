import fs from 'fs';
import path from 'path';

/**
 * Found 2026-12-18 on a simulator walk-through: tapping "Start checking" opened
 * the room board under iOS's default navigation bar, titled with the raw route
 * "< (app)  inspection/board", stacked above the screen's own Back link.
 *
 * The root Stack registered routes one by one to hide that bar, so any route
 * left off the list got it: inspection/board, inspection/room/[roomDayId],
 * job/[id] and offer/[id] all had. The same gap was fixed for `assistant` on
 * 2026-09-21 and reopened by the next screen added. Hiding the bar in
 * screenOptions, as worker-app does, covers routes nobody has listed yet.
 *
 * A source assertion on purpose: the failure is navigator configuration, and
 * it comes back by adding a screen file, which no single-screen render sees.
 */
const layout = fs.readFileSync(path.join(__dirname, '..', 'app', '_layout.tsx'), 'utf8');

describe('root stack has no default header for unlisted routes', () => {
  it('hides the default header in screenOptions, not route by route', () => {
    expect(layout).toMatch(/<Stack\s+screenOptions=\{\{\s*headerShown:\s*false\s*\}\}\s*>/);
  });

  it('keeps the one screen that wants the native bar opting back in', () => {
    expect(layout).toMatch(/title: t\('nav\.attendanceDetail'\), headerShown: true/);
  });
});

import { describe, it, expect, jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import type { Board } from '@/types/api';
import { ORLA_CLEARANCE } from '@/components/ChatLauncher';

/**
 * W-R20 / W-R10 (audit 2026-12-20, checker copy): the floating Orla button sat
 * over the last list item and footer on every screen that scrolls to the
 * bottom. Each such screen must pad its scroll content by ORLA_CLEARANCE.
 *
 * Rendered for the inspection board, which is the one screen that can be
 * mounted without a router or store. The rest are checked by source shape,
 * because mounting Home, Schedule and Profile means mocking most of the app.
 */

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useSegments: () => [],
  Link: () => null,
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { InspectionBoard } = require('@/components/InspectionBoard');

const board: Board = {
  hotel: { id: 'h1', name: 'Hotel Lindenhof' },
  hotels: [{ id: 'h1', name: 'Hotel Lindenhof' }],
  day: '2026-12-23',
  floors: [],
};

describe('Orla clearance on scrolling screens', () => {
  it('the inspection board pads its scroll content by the clearance', async () => {
    const s = await render(<InspectionBoard board={board} onRefresh={async () => undefined} />);
    const scroll = s.root!.queryAll((n: any) => n.props?.contentContainerStyle !== undefined)[0];
    const padding = StyleSheet.flatten(scroll.props.contentContainerStyle).paddingBottom;
    expect(padding).toBe(ORLA_CLEARANCE);
  });

  it('the clearance covers the tab bar, the button and the gap above it', () => {
    // Tab bar (56) + gap (16) + button (16+20+16) + gap (16) = 140. Checked as a
    // floor, so the constant may grow without this test becoming wrong.
    expect(ORLA_CLEARANCE).toBeGreaterThanOrEqual(140);
  });

  const root = path.join(__dirname, '..');
  const screens = [
    'app/(app)/index.tsx',
    'app/(app)/shifts.tsx',
    'app/(app)/notifications.tsx',
    'app/(app)/leaderboard.tsx',
    'app/(app)/profile.tsx',
    'app/settings.tsx',
    'components/InspectionBoard.tsx',
  ];
  it.each(screens)('%s imports the clearance and applies it as paddingBottom', (rel) => {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    expect(src).toMatch(/import \{ ORLA_CLEARANCE \} from '@\/components\/ChatLauncher';/);
    expect(src).toMatch(/paddingBottom: ORLA_CLEARANCE/);
  });
});

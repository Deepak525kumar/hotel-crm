import { readFileSync } from 'fs';
import { join } from 'path';

import { buildRoomPrompt } from '@/lib/room-prompt';

const t = (k: string, v: Record<string, unknown> = {}) => `${k}${JSON.stringify(v)}`;

describe('room prompt (daily reminder)', () => {
  it('builds the same buttons as the web', () => {
    const r = buildRoomPrompt(t, [{ id: 'a', name: 'Hotel Alder', yesterday_set: true }]);
    expect(r.suggestions).toEqual([
      'housekeeping.prompt.copy{"hotel":"Hotel Alder"}',
      'housekeeping.prompt.set{"hotel":"Hotel Alder"}',
    ]);
  });

  it('stays the web builder with single quotes (the two must not drift)', () => {
    const web = readFileSync(join(__dirname, '../../../../frontend/lib/room-prompt.ts'), 'utf8');
    const mine = readFileSync(join(__dirname, '../lib/room-prompt.ts'), 'utf8');
    const strip = (s: string) => s.replace(/["']/g, "'").replace(/^ \* The (web|manager app) builds.*\n.*\n/m, '');
    expect(strip(mine)).toBe(strip(web));
  });
});

import { readFileSync } from 'fs';
import { join } from 'path';

import { parseRoomList } from '@/lib/room-list';

/**
 * The phone previews a pasted room list with a COPY of the web parser (the
 * apps share no code with frontend/). If the two drift, a list that previews
 * as 120 rooms on one surface previews differently on the other, and the
 * manager trusts whichever they used. So the copy must equal the original
 * below its three-line header.
 */
describe('room-list parser copy', () => {
  it('is byte-identical to frontend/lib/room-list.ts below the header', () => {
    const copy = readFileSync(join(__dirname, '../lib/room-list.ts'), 'utf8').split('\n').slice(3).join('\n');
    const web = readFileSync(join(__dirname, '../../../../frontend/lib/room-list.ts'), 'utf8');
    expect(copy).toBe(web);
  });

  it('parses floor lines with ranges', () => {
    expect(parseRoomList('2. OG: 201-203').rooms.map((r) => r.number)).toEqual(['201', '202', '203']);
  });
});

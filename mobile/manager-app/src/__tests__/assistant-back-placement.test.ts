/**
 * 2026-12-18 walk-through: Orla's "← Back" sat inline with the title while
 * every other screen stacks it above. The header must lay out as a column.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const src = readFileSync(join(__dirname, '../app/assistant.tsx'), 'utf8');

test('assistant header stacks the back link above the title', () => {
  const header = src.match(/\n  header: \{([^}]*)\}/);
  expect(header?.[1]).toMatch(/flexDirection: 'column'/);
});

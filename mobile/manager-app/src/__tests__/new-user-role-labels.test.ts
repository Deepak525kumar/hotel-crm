/**
 * 2026-12-18: the New user role picker listed raw values ("regional_manager")
 * instead of the translated labels the rest of the app uses.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const src = readFileSync(join(__dirname, '../app/team/new.tsx'), 'utf8');

test('role options use translated labels', () => {
  expect(src).toMatch(/label:\s*t\(roleLabelKey\(r\)\)/);
  expect(src).not.toMatch(/label:\s*r\s*[,}]/);
});

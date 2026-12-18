/**
 * 2026-12-18 simulator walk-through: the profile badge read the raw role
 * string ("worker" / "checker", lower-case) while every other screen showed
 * the translated "Worker" / "Checker". The badge must go through `roles.*`.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const src = readFileSync(join(__dirname, '../app/(app)/profile.tsx'), 'utf8');

test('profile role badge is translated, not the raw role', () => {
  expect(src).toMatch(/label=\{t\(`roles\.\$\{user\.role\}`/);
  expect(src).not.toMatch(/label=\{user\.role\}/);
});

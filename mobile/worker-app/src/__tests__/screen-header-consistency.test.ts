/**
 * 2026-12-18 walk-through: worker's Leaderboard showed its subtitle ABOVE the
 * title while checker's sat below, and Job Marketplace used a smaller bare
 * text title instead of ScreenHeader like every other tab.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');

test('ScreenHeader renders the title before the subtitle', () => {
  const ui = read('components/ui/index.tsx');
  const body = ui.slice(ui.indexOf('export function ScreenHeader'), ui.indexOf('export function SectionHeader'));
  expect(body.indexOf('{title}')).toBeGreaterThan(-1);
  expect(body.indexOf('{title}')).toBeLessThan(body.indexOf('{subtitle}'));
});

test('Job Marketplace uses ScreenHeader for its title', () => {
  expect(read('app/(app)/marketplace.tsx')).toMatch(/<ScreenHeader title=\{t\('nav\.marketplace'\)\}/);
});

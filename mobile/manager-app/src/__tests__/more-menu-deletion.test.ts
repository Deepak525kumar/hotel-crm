import { buildMenu } from '@/lib/more-menu';

/**
 * A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23: the Deletion requests
 * entry is for the three roles that may complete a deletion. Exact-match
 * gates: regional_manager is the role most often left out.
 */
const t = (key: string) => key;
const ROUTE = '/deletion-requests';

const hasEntry = (role: string, scopeKind: string) =>
  buildMenu({ t, role, scopeKind, chatbotAvailable: false }).some((g) =>
    g.items.some((i) => i.route === ROUTE)
  );

describe('More menu: Deletion requests', () => {
  it.each([
    ['manager', 'hotel'],
    ['regional_manager', 'group'],
    ['admin', 'global'],
  ])('is visible to %s', (role, scope) => {
    expect(hasEntry(role, scope)).toBe(true);
  });

  it.each([
    ['worker', 'hotel'],
    ['checker', 'hotel'],
  ])('is hidden from %s', (role, scope) => {
    expect(hasEntry(role, scope)).toBe(false);
  });
});

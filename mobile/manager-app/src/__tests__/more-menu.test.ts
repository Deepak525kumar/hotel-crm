import { buildMenu, filterMenu, splitQuick } from '@/lib/more-menu';

const t = (key: string) => key;

describe('the More menu', () => {
  const managerMenu = buildMenu({ t, role: 'manager', scopeKind: 'hotel', chatbotAvailable: true });
  const rmMenu = buildMenu({ t, role: 'regional_manager', scopeKind: 'group', chatbotAvailable: true });
  const adminMenu = buildMenu({ t, role: 'admin', scopeKind: 'global', chatbotAvailable: true });

  it('is grouped, not one flat list', () => {
    expect(managerMenu.length).toBeGreaterThan(3);
    expect(managerMenu.every((g) => g.items.length > 0)).toBe(true);
  });

  /**
   * The row and the floating launcher must agree.
   *
   * `ChatLauncher` has always hidden itself when the probe fails -- the flag
   * is off, or the feature is not permitted for this user -- while this row
   * navigated regardless, so a manager could reach an assistant screen
   * talking to a 404 by a route the app itself said was unavailable.
   */
  it('shows the assistant only when the backend is serving it', () => {
    const hasAssistant = (menu: ReturnType<typeof buildMenu>) =>
      menu.some((g) => g.items.some((i) => i.route === '/assistant'));

    expect(hasAssistant(buildMenu({ t, role: 'manager', scopeKind: 'hotel', chatbotAvailable: true }))).toBe(true);
    expect(hasAssistant(buildMenu({ t, role: 'manager', scopeKind: 'hotel', chatbotAvailable: false }))).toBe(false);
  });

  // The whole point of the archive entry existing only for an admin: a row
  // that opens a 403 teaches the manager the app is unreliable.
  it('shows Archive to an admin and to nobody else', () => {
    const hasArchive = (menu: ReturnType<typeof buildMenu>) =>
      menu.some((g) => g.items.some((i) => i.route === '/admin/archive'));
    expect(hasArchive(adminMenu)).toBe(true);
    expect(hasArchive(managerMenu)).toBe(false);
    expect(hasArchive(rmMenu)).toBe(false);
  });

  /**
   * An admin is identified by GLOBAL SCOPE as well as the role string.
   *
   * An admin and a regional manager both have a null `scope_hotel_id`, and
   * branching on the role alone has already put an RM in the admin branch in
   * this codebase.
   */
  it('does not treat a role of admin without global scope as an admin', () => {
    const odd = buildMenu({ t, role: 'admin', scopeKind: 'hotel', chatbotAvailable: true });
    expect(odd.some((g) => g.items.some((i) => i.route === '/admin/archive'))).toBe(false);
  });

  /**
   * The org chart is GONE (2026-09-23, project owner's decision).
   *
   * It rendered the endpoint's raw JSON because the client never pinned that
   * response's shape, and it shared a route with Hotels, so both menu rows
   * opened the same screen.
   */
  it('no longer offers an org chart', () => {
    for (const menu of [managerMenu, rmMenu, adminMenu]) {
      expect(menu.some((g) => g.items.some((i) => i.label === 'hotels.orgChart'))).toBe(false);
    }
  });

  /**
   * Hotels and Hotel groups are SEPARATE destinations.
   *
   * Both pointed at '/hotels' until 2026-09-23: the org-chart row opened the
   * hotels screen, and React warned "Encountered two children with the same
   * key, /hotels" — the duplicated route WAS the key. Asserting route
   * uniqueness catches the whole class, not just this instance.
   */
  it('gives every destination a distinct route', () => {
    for (const menu of [managerMenu, rmMenu, adminMenu]) {
      const routes = menu.flatMap((g) => g.items.map((i) => i.route));
      expect(new Set(routes).size).toBe(routes.length);
    }
  });

  it('offers hotel groups as its own screen', () => {
    expect(
      managerMenu.some((g) => g.items.some((i) => i.route === '/hotel-groups'))
    ).toBe(true);
  });

  // Users is a tab; listing it again makes the menu a sitemap.
  it('does not repeat the tabs', () => {
    for (const menu of [managerMenu, rmMenu, adminMenu]) {
      const routes = menu.flatMap((g) => g.items.map((i) => i.route));
      expect(routes).not.toContain('/(app)/team');
    }
  });

  // Attendance was hidden on 2026-09-23 and brought back into More on
  // 2026-12-11 (owner: "where does a manager see check-ins and check-outs?").
  // All three roles, regional manager included -- the screen is scoped
  // server-side, so nothing here branches on who is looking.
  it('lists attendance for manager, regional manager and admin', () => {
    for (const menu of [managerMenu, rmMenu, adminMenu]) {
      expect(menu.some((g) => g.items.some((i) => i.route === '/(app)/attendance'))).toBe(true);
    }
  });
});

describe('menu search', () => {
  const menu = buildMenu({ t, role: 'admin', scopeKind: 'global', chatbotAvailable: true });

  it('returns everything for an empty query', () => {
    expect(filterMenu(menu, '')).toHaveLength(menu.length);
    expect(filterMenu(menu, '   ')).toHaveLength(menu.length);
  });

  /**
   * Keywords, not just labels.
   *
   * A manager should not have to guess the product's own word for a thing:
   * "salary" has to find Payslips and "rota" has to find the schedule, or the
   * search is only useful to people who already know where everything is.
   */
  it('matches on keywords as well as labels', () => {
    const bySalary = filterMenu(menu, 'salary');
    expect(bySalary.flatMap((g) => g.items).some((i) => i.route === '/payslips')).toBe(true);

    const byRanking = filterMenu(menu, 'ranking');
    expect(byRanking.flatMap((g) => g.items).some((i) => i.route === '/leaderboard')).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(filterMenu(menu, 'SALARY').flatMap((g) => g.items).length).toBeGreaterThan(0);
  });

  // A header with nothing under it reads as a loading bug.
  it('drops groups that have no matches rather than showing an empty header', () => {
    const results = filterMenu(menu, 'salary');
    expect(results.every((g) => g.items.length > 0)).toBe(true);
  });

  it('returns nothing for a term that matches nothing', () => {
    expect(filterMenu(menu, 'zzzzz')).toEqual([]);
  });
});

// 2026-12-14 redesign: four large tiles on top, listed nowhere else.
describe('the More quick tiles', () => {
  const menu = buildMenu({ t, role: 'regional_manager', scopeKind: 'group', chatbotAvailable: true });

  it('are the four places opened every shift', () => {
    expect(splitQuick(menu).quick.map((i) => i.route)).toEqual(['/assignments', '/(app)/attendance', '/housekeeping', '/requests']);
  });

  it('are not listed a second time, and no group is left empty', () => {
    const { quick, rest } = splitQuick(menu);
    const listed = rest.flatMap((g) => g.items.map((i) => i.route));
    for (const q of quick) expect(listed).not.toContain(q.route);
    expect(rest.every((g) => g.items.length > 0)).toBe(true);
  });

  it('every row has an icon and a tone', () => {
    for (const item of menu.flatMap((g) => g.items)) {
      expect(item.symbol.ios).toBeTruthy();
      expect(item.symbol.android).toBeTruthy();
      expect(['primary', 'success', 'warning', 'danger', 'neutral']).toContain(item.tone);
    }
  });
});

import type { SymbolViewProps } from 'expo-symbols';

/** Colour family of a row's icon tile; resolved against the theme, never a literal. */
export type MenuTone = 'primary' | 'success' | 'warning' | 'danger' | 'neutral';

export type MenuItem = {
  route: string;
  label: string;
  hint?: string;
  /**
   * SF Symbol name on iOS, Material icon name on Android. Replaced the
   * one-character glyphs (2026-12-14, owner: the More tab looked "a little
   * boring"); expo-symbols was already used by the tab bar.
   */
  symbol: Extract<SymbolViewProps['name'], object>;
  tone: MenuTone;
  /** One of the large tiles at the top: the places a manager opens every shift. */
  quick?: boolean;
  /** Searchable terms beyond the label, so "rota" finds Calendar. */
  keywords?: string[];
};

export type MenuGroup = { key: string; title: string; items: MenuItem[] };

type Translate = (key: string) => string;

/**
 * The More menu, grouped by what a manager is trying to DO.
 *
 * Grouped by task, not by backend module. "Payslips" sits with People
 * because a manager fulfilling one is thinking about a person, not about the
 * HR service — and a menu organised by the server's module boundaries is a
 * menu organised for the people who built it.
 *
 * Order within the file is the order on screen, and the groups are ordered by
 * expected frequency: the work of the day first, the org behind it second,
 * personal settings last. That mirrors the advice that grouped menus should
 * put the most-used category at the top rather than sorting alphabetically.
 *
 * ATTENDANCE is listed under the day's work (2026-12-11). It was hidden on
 * 2026-09-23 and reachable only from two dashboard cards that appear when
 * there is something to verify, so a manager asking "who checked in today?"
 * had no way in. It stays out of the TAB bar, which is full.
 */
export function buildMenu(context: {
  t: Translate;
  role: string | null | undefined;
  scopeKind: string;
  /**
   * Whether the backend is actually serving the assistant for THIS user.
   *
   * Required rather than optional on purpose. This row used to be
   * unconditional while `ChatLauncher` hid itself on the same signal, so the
   * two disagreed: with `FEATURE_CHATBOT` off, or for a user the feature is
   * not permitted for, the floating button correctly vanished and this row
   * still navigated to a screen talking to a 404. A caller that forgets the
   * flag should fail to compile, not silently reopen that.
   */
  chatbotAvailable: boolean;
}): MenuGroup[] {
  const { t, role, scopeKind, chatbotAvailable } = context;
  // An admin is distinguished by GLOBAL SCOPE as well as the role string: an
  // admin and a regional manager both have a null scope_hotel_id, and the
  // role alone has put an RM in the admin branch before.
  const isAdmin = role === 'admin' && scopeKind === 'global';

  const groups: MenuGroup[] = [
    {
      key: 'work',
      title: t('nav.assignments'),
      items: [
        {
          route: '/assignments',
          label: t('nav.assignments'),
          symbol: { ios: 'rectangle.stack', android: 'assignment' }, tone: 'primary', quick: true,
          keywords: ['shift', 'shifts', 'work'],
        },
        {
          route: '/(app)/attendance',
          label: t('nav.attendance'),
          symbol: { ios: 'person.badge.clock', android: 'how_to_reg' }, tone: 'success', quick: true,
          keywords: ['check in', 'check out', 'checked in', 'late', 'absent', 'no show', 'verify', 'timesheet'],
        },
        {
          route: '/housekeeping',
          label: t('nav.housekeeping'),
          symbol: { ios: 'bed.double', android: 'bed' }, tone: 'primary', quick: true,
          keywords: ['rooms', 'room board', 'occupancy', 'departure', 'stayover', 'zimmer', 'belegung'],
        },
        {
          route: '/requests',
          label: t('nav.requests'),
          symbol: { ios: 'megaphone', android: 'campaign' }, tone: 'warning', quick: true,
          keywords: ['job', 'broadcast', 'vacancy', 'open'],
        },
        {
          route: '/review-queue',
          label: t('nav.reviewQueue'),
          symbol: { ios: 'checkmark.seal', android: 'verified' }, tone: 'warning',
          keywords: ['approve', 'application', 'onboarding'],
        },
      ],
    },
    {
      key: 'people',
      title: t('nav.users'),
      items: [
        // Users is NOT here: it is a tab in the bar, and listing it twice
        // makes the menu look like a sitemap rather than a set of choices.
        {
          route: '/payslips',
          label: t('hr.payslipRequests'),
          symbol: { ios: 'eurosign.circle', android: 'euro' }, tone: 'success',
          keywords: ['pay', 'payroll', 'salary', 'hr'],
        },
        { route: '/documents', label: t('nav.docs'), symbol: { ios: 'doc.text', android: 'description' }, tone: 'neutral', keywords: ['file', 'upload', 'contract'] },
        // A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23. The three roles that
        // may complete a deletion, spelled out: an exact-match gate that omits
        // regional_manager would hide this from the one role that handles a group.
        ...(role === 'admin' || role === 'manager' || role === 'regional_manager'
          ? ([
              {
                route: '/deletion-requests',
                label: t('deletionRequests.title'),
                symbol: { ios: 'trash', android: 'delete' }, tone: 'danger',
                keywords: ['delete', 'deletion', 'account', 'remove', 'gdpr'],
              },
            ] satisfies MenuItem[])
          : []),
      ],
    },
    {
      key: 'org',
      title: t('nav.hotels'),
      items: [
        // Two DISTINCT routes. Both of these pointed at '/hotels' until
        // 2026-09-23, which sent the org-chart row to the hotels screen and
        // made React warn about two children with the same key — the duplicate
        // route was the key.
        { route: '/hotels', label: t('nav.hotels'), symbol: { ios: 'building.2', android: 'apartment' }, tone: 'primary', keywords: ['property', 'site'] },
        {
          route: '/hotel-groups',
          label: t('nav.hotelGroups'),
          symbol: { ios: 'square.grid.3x3', android: 'domain' }, tone: 'neutral',
          keywords: ['group', 'region', 'portfolio'],
        },
      ],
    },
    {
      key: 'insight',
      title: t('nav.analytics'),
      items: [
        { route: '/analytics', label: t('nav.analytics'), symbol: { ios: 'chart.bar', android: 'bar_chart' }, tone: 'primary', keywords: ['stats', 'report', 'kpi'] },
        {
          route: '/leaderboard',
          label: t('nav.leaderboard'),
          symbol: { ios: 'star', android: 'star' }, tone: 'warning',
          keywords: ['ranking', 'top', 'quality', 'rating'],
        },
        // S-37. The only way to reach three of the four report datasets:
        // nothing in the web portal spends `reports:export-team` at all.
        {
          route: '/reports',
          label: t('nav.reports'),
          symbol: { ios: 'square.and.arrow.down', android: 'download' }, tone: 'neutral',
          keywords: ['export', 'xlsx', 'pdf', 'download', 'csv'],
        },
      ],
    },
    {
      key: 'account',
      title: t('nav.account'),
      items: [
        { route: '/notifications', label: t('nav.notifications'), symbol: { ios: 'bell', android: 'notifications' }, tone: 'danger', keywords: ['alert'] },
        // Gated on the live probe, exactly as `ChatLauncher` is -- see
        // `chatbotAvailable` above for the disagreement this closes.
        ...(chatbotAvailable
          ? ([
              {
                route: '/assistant',
                label: t('chatbot.title'),
                symbol: { ios: 'sparkles', android: 'auto_awesome' }, tone: 'primary',
                keywords: ['orla', 'ai', 'ask', 'help'],
              },
            ] satisfies MenuItem[])
          : []),
        // Settings lives on the Profile tab now, and is not duplicated here.
        //
        // "My onboarding" is gone too, and not because it was untidy: the
        // AuthGuard redirects anyone who is NOT gated away from /onboarding,
        // so for any active manager the row bounced straight back to Home.
        // Reported as "the my onboarding tab takes me to the home screen, why
        // is that, it's broken" — it was working exactly as written, and the
        // entry should never have existed for an active user.
      ],
    },
  ];

  if (isAdmin) {
    groups.push({
      key: 'admin',
      title: t('nav.archive'),
      items: [
        {
          route: '/admin/archive',
          label: t('nav.archive'),
          symbol: { ios: 'archivebox', android: 'archive' }, tone: 'neutral',
          keywords: ['deleted', 'restore', 'archived'],
        },
      ],
    });
  }

  return groups;
}

/**
 * Narrows the menu to what matches, keeping group structure.
 *
 * Matches the label AND the keywords, so "rota" finds Calendar and "salary"
 * finds Payslips — a manager should not have to guess the product's own word
 * for a thing. Empty groups drop out rather than rendering a header with
 * nothing under it.
 */
export function filterMenu(groups: readonly MenuGroup[], query: string): MenuGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...groups];

  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        const haystack = [item.label, item.hint ?? '', ...(item.keywords ?? [])]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      }),
    }))
    .filter((group) => group.items.length > 0);
}

/**
 * The quick tiles, then the remaining groups without them. A quick item is
 * not listed twice; a group left empty drops out.
 */
export function splitQuick(groups: readonly MenuGroup[]): { quick: MenuItem[]; rest: MenuGroup[] } {
  const quick = groups.flatMap((g) => g.items.filter((i) => i.quick));
  const rest = groups
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.quick) }))
    .filter((g) => g.items.length > 0);
  return { quick, rest };
}

import { readFileSync } from 'fs';
import { join } from 'path';

import { render, screen } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { api } from '@hotel-crm/mobile-shared';

import { NotificationBell, unreadBadge } from '@/components/NotificationBell';

/**
 * Owner 2026-12-14: "we need to add the notification icon in the managers
 * app". A bell existed, but drew a glyph nobody read as a bell, was missing
 * from Home, and cached apart from the list, so reading a notification left
 * the badge lit until the next poll.
 */
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const n = (id: string, read: boolean) => ({ id, title: 't', body: 'b', read_at: read ? '2026-12-14T08:00:00Z' : null, created_at: '2026-12-14T07:00:00Z' });

describe('unreadBadge', () => {
  it('shows nothing at zero, the count up to 9, then 9+', () => {
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(3)).toBe('3');
    expect(unreadBadge(12)).toBe('9+');
  });
});

describe('NotificationBell', () => {
  it('counts unread on the same cache key as the notifications screen', async () => {
    jest.spyOn(api.notifications, 'list').mockResolvedValue([n('1', false), n('2', false), n('3', true)] as never);
    const cache = new Map();
    await render(
      <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>
        <NotificationBell />
      </SWRConfig>
    );
    expect(await screen.findByText('2')).toBeTruthy();
    expect(screen.getByLabelText(/, 2$/)).toBeTruthy();
    // The list and detail screens revalidate 'notifications' after a read.
    expect([...cache.keys()]).toContain('notifications');
  });

  it('Home carries the bell', () => {
    // Behaviour is covered above; this pins where it is mounted, because the
    // owner's report was that Home had none.
    const src = readFileSync(join(__dirname, '../app/(app)/index.tsx'), 'utf8');
    expect(src).toMatch(/ScreenHeader title=\{t\('nav\.home'\)\} action=\{<NotificationBell \/>\}/);
  });
});

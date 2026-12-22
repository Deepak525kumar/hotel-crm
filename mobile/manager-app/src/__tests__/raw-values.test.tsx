import { render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SWRConfig } from 'swr';

import { ToastProvider, api } from '@hotel-crm/mobile-shared';

import HotelGroups from '@/app/hotel-groups';
import { longDate, shortDay } from '@/lib/assignment-groups';

/**
 * Raw values a person should never read, found on the 2026-12-18 simulator
 * walk-through of every manager screen:
 *  - Hotel groups printed the regional manager's user id ("cmxq24wiu01...")
 *    under the group name: a hotel manager cannot read the user list the id
 *    was resolved from, and workerName() falls back to the id.
 *  - Profile printed the onboarding date as "2026-12-16T11:38:54.796Z".
 * Fictional names.
 */

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
}));

afterEach(() => jest.restoreAllMocks());

describe('Hotel groups', () => {
  it("shows the regional manager's name from the server, never their user id", async () => {
    jest.spyOn(api.crm, 'hotelGroups').mockResolvedValue([
      { id: 'g1', name: 'Nordgruppe', regional_manager_user_id: 'cmrmid000secret', regional_manager_name: 'Rhea Testperson', is_active: true },
    ] as never);
    jest.spyOn(api.crm, 'hotels').mockResolvedValue([] as never);
    // A hotel manager's user list does not include the RM.
    jest.spyOn(api.users, 'list').mockResolvedValue([] as never);

    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <ToastProvider>
            <HotelGroups />
          </ToastProvider>
        </SWRConfig>
      </SafeAreaProvider>
    );
    expect(await screen.findByText('Rhea Testperson')).toBeTruthy();
    expect(screen.queryByText('cmrmid000secret')).toBeNull();
  });
});

describe('longDate', () => {
  it('shows a timestamp as a readable Berlin calendar day, not the raw ISO string', () => {
    expect(longDate('2026-12-16T11:38:54.796Z', 'en-GB')).toBe('16 Dec 2026');
    // 23:30 UTC is already the next day in Berlin.
    expect(longDate('2026-12-16T23:30:00.000Z', 'en-GB')).toBe('17 Dec 2026');
  });

  it('accepts a date-only key and follows the language', () => {
    expect(longDate('2027-02-10', 'en-GB')).toBe('10 Feb 2027');
    expect(longDate('2027-02-10', 'de')).toMatch(/^10\. Feb\.? 2027$/);
  });

  it('returns empty for no value and the input for an unreadable one', () => {
    expect(longDate(null, 'en')).toBe('');
    expect(longDate('nonsense', 'en')).toBe('nonsense');
  });

  // Owner D25 (2026-12-20): the year only when it is not the current one.
  it('matches the short form the board and assignments already use', () => {
    jest.useFakeTimers({ now: new Date('2027-01-15T10:00:00Z') });
    try {
      expect(shortDay('2027-02-10', 'en-GB')).toBe('Wed 10 Feb');
    } finally {
      jest.useRealTimers();
    }
  });

  it('names the year when the day is not in the current year', () => {
    jest.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z') });
    try {
      expect(shortDay('2027-02-10', 'en-GB')).toBe('Wed, 10 Feb 2027');
    } finally {
      jest.useRealTimers();
    }
  });
});

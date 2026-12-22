import { render, screen, waitFor } from '@testing-library/react-native';
import i18n from '@hotel-crm/mobile-shared/src/lib/i18n';

import { api, useAuthStore } from '@hotel-crm/mobile-shared';
import { ConsentGate } from '@/components/consent/ConsentGate';

/**
 * Which language the daily notice is asked in (found 2026-12-23 on the 1.0.6
 * simulator pass). A manager with no stored preference has the app in the
 * phone's language; the server falls back to German when no language is sent,
 * so they met a German notice under English buttons. With a preference stored
 * the server already serves it, and the app follows it, so nothing is sent.
 */
const notice = {
  consent_instance: 'daily-access-gate',
  notice_version: 'v2',
  notice_content: 'text',
  language: 'en',
  rtl: false,
};

describe('ConsentGate notice language', () => {
  let requestNotice: jest.SpyInstance;

  beforeEach(async () => {
    await i18n.changeLanguage('en');
    jest.spyOn(api.consent, 'getGateState').mockResolvedValue({ enforced: true });
    jest.spyOn(api.consent, 'getStatus').mockResolvedValue({ status: 'absent' } as never);
    requestNotice = jest.spyOn(api.consent, 'requestNotice').mockResolvedValue(notice as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    useAuthStore.setState({ user: null });
  });

  it('asks in the language on screen when the manager has no stored preference', async () => {
    useAuthStore.setState({ user: { id: 'u1', role: 'manager', preferred_language: null } as never });
    await render(
      <ConsentGate>
        <></>
      </ConsentGate>,
    );
    await waitFor(() => expect(requestNotice).toHaveBeenCalled());
    expect(requestNotice).toHaveBeenLastCalledWith('daily-access-gate', 'en');
  });

  it('sends no language when a preference is stored, so the server serves that one', async () => {
    useAuthStore.setState({ user: { id: 'u1', role: 'manager', preferred_language: 'uk' } as never });
    await render(
      <ConsentGate>
        <></>
      </ConsentGate>,
    );
    await waitFor(() => expect(requestNotice).toHaveBeenCalled());
    expect(requestNotice).toHaveBeenLastCalledWith('daily-access-gate', undefined);
  });
});

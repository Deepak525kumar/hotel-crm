import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { api, useAuthStore } from '@hotel-crm/mobile-shared';
import type { ConsentNotice } from '@hotel-crm/mobile-shared';
import { ConsentNoticeBody, ConsentNoticeCard } from '@/components/consent/ConsentNoticeCard';
import { ConsentGate } from '@/components/consent/ConsentGate';

/**
 * The structured consent notice (`notice` on POST /consent/request). The
 * body collapses each section behind its heading, Grant and Decline live in a
 * bar that stays pinned below the scroll, and an older backend that omits
 * `notice` still shows the plain `notice_content`.
 *
 * Wording in the sample avoids the words "grant" and "decline" so the button
 * queries cannot match document text.
 */
const structured: ConsentNotice = {
  consent_instance: 'daily-access',
  notice_version: 'v2-2026-12-20',
  notice_content: 'Plain fallback text',
  language: 'en',
  rtl: false,
  notice: {
    title: 'Daily access notice',
    summary: 'We record your attendance and hours each day.',
    sections: [
      { heading: 'Who we are', body: 'FHM Hotelservice GmbH runs the app.' },
      { heading: 'What we keep', body: '• Attendance\n• Hours worked' },
    ],
    footer: 'FHM Hotelservice GmbH · Berlin · 2026-12-20 · v2-2026-12-20',
    binding_note: 'Only the German version is legally binding.',
  },
};

const legacy: ConsentNotice = {
  consent_instance: 'daily-access',
  notice_version: 'v1-legacy',
  notice_content: 'Legacy plain notice text.',
  language: 'en',
  rtl: false,
};

const originalLogout = useAuthStore.getState().logout;

afterEach(() => {
  jest.restoreAllMocks();
  useAuthStore.setState({ user: null, logout: originalLogout });
});

describe('ConsentNoticeBody with a structured notice', () => {
  it('shows the title and the summary', async () => {
    await render(<ConsentNoticeBody notice={structured} />);
    expect(screen.getByText('Daily access notice')).toBeTruthy();
    expect(screen.getByText('We record your attendance and hours each day.')).toBeTruthy();
  });

  it('hides a section body until its heading is pressed, then shows it', async () => {
    await render(<ConsentNoticeBody notice={structured} />);
    const heading = screen.getByRole('button', { name: 'Who we are' });
    expect(heading.props.accessibilityState).toEqual({ expanded: false });
    expect(screen.queryByText('FHM Hotelservice GmbH runs the app.')).toBeNull();

    fireEvent.press(heading);

    // The re-render lands asynchronously in this RNTL version, so wait for it.
    expect(await screen.findByText('FHM Hotelservice GmbH runs the app.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Who we are' }).props.accessibilityState).toMatchObject({
      expanded: true,
    });
  });

  it('shows the binding note and the footer', async () => {
    await render(<ConsentNoticeBody notice={structured} />);
    expect(screen.getByText('Only the German version is legally binding.')).toBeTruthy();
    expect(
      screen.getByText('FHM Hotelservice GmbH · Berlin · 2026-12-20 · v2-2026-12-20'),
    ).toBeTruthy();
  });

  it('never shows the "Notice version" label', async () => {
    await render(<ConsentNoticeBody notice={structured} />);
    expect(screen.queryByText(/Notice version/)).toBeNull();
  });

  it('writes the summary right to left when rtl is true', async () => {
    await render(<ConsentNoticeBody notice={{ ...structured, rtl: true }} />);
    const summary = StyleSheet.flatten(
      screen.getByText('We record your attendance and hours each day.').props.style,
    );
    expect(summary.writingDirection).toBe('rtl');
    expect(summary.textAlign).toBe('right');
  });
});

describe('ConsentNoticeBody without a structured notice', () => {
  it('shows notice_content as plain text', async () => {
    await render(<ConsentNoticeBody notice={legacy} />);
    expect(screen.getByText('Legacy plain notice text.')).toBeTruthy();
  });

  it('never shows the "Notice version" label', async () => {
    await render(<ConsentNoticeBody notice={legacy} />);
    expect(screen.queryByText(/Notice version/)).toBeNull();
  });
});

describe('ConsentNoticeCard', () => {
  it('calls onDecide with GRANTED when Grant is pressed', async () => {
    const onDecide = jest.fn();
    await render(<ConsentNoticeCard notice={structured} deciding={null} onDecide={onDecide} />);
    fireEvent.press(screen.getByText(/grant/i));
    expect(onDecide).toHaveBeenCalledWith('GRANTED');
  });
});

describe('ConsentGate', () => {
  it('shows the decision bar and the notice title once the notice loads', async () => {
    useAuthStore.setState({ user: { id: 'u1', role: 'manager' } as never });
    jest.spyOn(api.consent, 'getGateState').mockResolvedValue({ enforced: true });
    jest.spyOn(api.consent, 'getStatus').mockResolvedValue({ status: 'absent' } as never);
    jest.spyOn(api.consent, 'requestNotice').mockResolvedValue(structured);

    await render(
      <ConsentGate>
        <></>
      </ConsentGate>,
    );

    expect(await screen.findByTestId('consent-decision-bar')).toBeTruthy();
    expect(screen.getByText('Daily access notice')).toBeTruthy();
  });
});

import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { api } from '@/lib/api';
import { useAuthStore } from '@/stores/auth-store';
import { ConsentGate } from '@/components/consent/ConsentGate';
import { ConsentNoticeBody, ConsentNoticeCard } from '@/components/consent/ConsentNoticeCard';
import { DAILY_ACCESS_GATE_INSTANCE } from '@/types/api';
import type { ConsentNotice } from '@/types/api';

/**
 * Structured consent notice (v2): the body shows a title, summary and
 * collapsible sections, and the decision bar is pinned outside the scroll.
 */
const sample: ConsentNotice = {
  consent_instance: DAILY_ACCESS_GATE_INSTANCE,
  notice_version: 'v2',
  notice_content: 'Plain fallback text',
  language: 'en',
  rtl: false,
  notice: {
    title: 'Daily access notice',
    summary: 'We record your check-in each day.',
    sections: [
      { heading: 'What we record', body: 'Your check-in time.\n• Room photos' },
      { heading: 'How long we keep it', body: 'Until your employment ends.' },
    ],
    footer: 'Example Co · Berlin · 2026-12-23 · v2',
    binding_note: 'Only the German text is binding.',
  },
};

const plainNotice: ConsentNotice = { ...sample, notice: undefined };

describe('ConsentNoticeBody', () => {
  it('shows the title and summary, and hides section bodies until the heading is pressed', async () => {
    await render(<ConsentNoticeBody notice={sample} />);
    expect(screen.getByText('Daily access notice')).toBeTruthy();
    expect(screen.getByText('We record your check-in each day.')).toBeTruthy();
    expect(screen.queryByText('Until your employment ends.')).toBeNull();

    const heading = screen.getByRole('button', { name: /How long we keep it/ });
    expect(heading.props.accessibilityState).toEqual({ expanded: false });
    await fireEvent.press(heading);
    expect(screen.getByText('Until your employment ends.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /How long we keep it/ }).props.accessibilityState).toEqual({
      expanded: true,
    });
  });

  it('shows the binding note and the footer', async () => {
    await render(<ConsentNoticeBody notice={sample} />);
    expect(screen.getByText('Example Co · Berlin · 2026-12-23 · v2')).toBeTruthy();
    expect(screen.getByText('Only the German text is binding.')).toBeTruthy();
  });

  it('shows notice_content when the notice field is absent', async () => {
    await render(<ConsentNoticeBody notice={plainNotice} />);
    expect(screen.getByText('Plain fallback text')).toBeTruthy();
  });

  it('never shows the hard-coded "Notice version" line', async () => {
    await render(<ConsentNoticeBody notice={sample} />);
    expect(screen.queryByText(/Notice version/)).toBeNull();
    await render(<ConsentNoticeBody notice={plainNotice} />);
    expect(screen.queryByText(/Notice version/)).toBeNull();
  });

  it('applies RTL writing direction to the summary when rtl is true', async () => {
    await render(<ConsentNoticeBody notice={{ ...sample, rtl: true }} />);
    const style = StyleSheet.flatten(screen.getByText('We record your check-in each day.').props.style);
    expect(style.writingDirection).toBe('rtl');
    expect(style.textAlign).toBe('right');
  });
});

describe('ConsentNoticeCard', () => {
  it('calls onDecide with GRANTED when Grant is pressed', async () => {
    const onDecide = jest.fn();
    await render(<ConsentNoticeCard notice={sample} deciding={null} onDecide={onDecide} />);
    await fireEvent.press(screen.getByRole('button', { name: /^(Grant|Erteilen|consent\.grant)$/ }));
    expect(onDecide).toHaveBeenCalledWith('GRANTED');
  });
});

describe('ConsentGate with a structured notice', () => {
  beforeEach(() => {
    useAuthStore.setState({ user: { id: 'u1', role: 'worker' } as never });
    jest.spyOn(api.consent, 'getGateState').mockResolvedValue({ enforced: true });
    jest.spyOn(api.consent, 'getStatus').mockResolvedValue({ status: 'absent' });
    jest.spyOn(api.consent, 'requestNotice').mockResolvedValue(sample);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    useAuthStore.setState({ user: null });
  });

  it('pins the decision bar and shows the notice title', async () => {
    await render(
      <ConsentGate>
        <></>
      </ConsentGate>,
    );
    expect(await screen.findByTestId('consent-decision-bar')).toBeTruthy();
    expect(screen.getByText('Daily access notice')).toBeTruthy();
  });
});

import { render, screen } from '@testing-library/react-native';
import { SWRConfig } from 'swr';

import { ToastProvider, api } from '@hotel-crm/mobile-shared';

import Payslips from '@/app/payslips';

/**
 * C4, 2026-12-20 full-traversal audit: every payslip request was listed under
 * the worker's raw user id ("cmxv12u7k003l13n8s6wkfqjm") with the status as
 * the server's enum, REQUESTED, in every language.
 */
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), canGoBack: () => true }),
}));

const ID = 'cmxv12u7k003l13n8s6wkfqjm';

beforeEach(() => {
  jest.spyOn(api.hr, 'listPayroll').mockResolvedValue([
    {
      id: 'p1', worker_id: ID, worker_name: 'Anna Braun', period_start: '2026-11-01', period_end: '2026-11-30',
      status: 'REQUESTED', fulfilled_by_id: null, fulfilled_at: null, escalated_at: null,
      created_at: '2026-12-01T09:00:00.000Z', updated_at: '2026-12-01T09:00:00.000Z',
    },
  ] as never);
});

const renderScreen = () =>
  render(
    <ToastProvider>
      <SWRConfig value={{ provider: () => new Map() }}>
        <Payslips />
      </SWRConfig>
    </ToastProvider>
  );

describe('payslip requests (manager app)', () => {
  it("shows the worker's name, not their user id", async () => {
    await renderScreen();
    expect(await screen.findByText('Anna Braun')).toBeTruthy();
    expect(screen.queryByText(ID)).toBeNull();
  });

  it('shows a translated status, not the raw enum', async () => {
    await renderScreen();
    expect(await screen.findByText('Requested')).toBeTruthy();
    expect(screen.queryByText('REQUESTED')).toBeNull();
  });
});

import { render, screen } from '@testing-library/react-native';

import { ContractStatusCard } from '@/components/hr/ContractStatusCard';
import '@/lib/i18n';

// C10 / W-R2 (2026-12-20 traversal): an ACTIVE employee, started months ago
// and with a fulfilled payslip, read "No Active Contract. You do not have a
// contract in the system yet." -- as if the job were not real.
describe('ContractStatusCard without a contract', () => {
  it('an ACTIVE employee is told the contract is not in the app, not that they have none', async () => {
    await render(<ContractStatusCard contract={null} loading={false} workerId="w1" employmentStatus="ACTIVE" />);
    expect(screen.getByText('Contract not in the app')).toBeTruthy();
    expect(screen.getByText(/Ask your manager for a copy/)).toBeTruthy();
    expect(screen.queryByText('No Active Contract')).toBeNull();
  });

  it('someone still onboarding keeps the original wording', async () => {
    await render(<ContractStatusCard contract={null} loading={false} workerId="w1" employmentStatus="PENDING" />);
    expect(screen.getByText('No Active Contract')).toBeTruthy();
  });
});

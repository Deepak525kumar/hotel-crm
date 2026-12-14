// Reported 2026-12-15: checkers could not be found when placing on the
// calendar; the sheets fetched role=worker only.
const mockList = jest.fn();
jest.mock('@hotel-crm/mobile-shared', () => ({ api: { users: { list: (q: unknown) => mockList(q) } } }));

import { listShiftStaff } from '@/lib/shift-staff';

describe('listShiftStaff', () => {
  it('offers workers and checkers, once each, by name', async () => {
    mockList.mockImplementation(async (q: { role: string }) =>
      q.role === 'worker'
        ? [{ id: 'w', first_name: 'Ben', last_name: 'A' }, { id: 'x', first_name: 'Ada', last_name: 'B' }]
        : [{ id: 'c', first_name: 'Cleo', last_name: 'C' }, { id: 'x', first_name: 'Ada', last_name: 'B' }]
    );
    const staff = await listShiftStaff();
    expect(mockList).toHaveBeenCalledWith(expect.objectContaining({ role: 'checker' }));
    expect(staff.map((u) => u.first_name)).toEqual(['Ada', 'Ben', 'Cleo']);
  });
});

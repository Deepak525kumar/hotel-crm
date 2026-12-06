import { mutate } from 'swr';

import { api } from '@hotel-crm/mobile-shared';

/**
 * The two writes Home performs inline. Each calls the same client method its
 * own screen uses, then revalidates EVERY cache entry under that screen's key
 * prefix, so the count on Home and the list on the screen drop together
 * rather than on the next poll.
 */

const keyStartsWith =
  (prefix: string) =>
  (key: unknown): boolean =>
    key === prefix || (Array.isArray(key) && key[0] === prefix);

/**
 * PATCH /attendance/:id {is_verified: true} -- the attendance detail screen's
 * call. No route-level gate: the service refuses self-scoped roles on
 * another's record and re-checks the record's hotel against the caller's
 * scope, so an out-of-scope id fails there, not here.
 */
export async function verifyAttendance(attendanceId: string): Promise<void> {
  await api.attendance.updateRecord(attendanceId, { is_verified: true });
  await mutate(keyStartsWith('attendance'));
}

/**
 * POST /hr/payroll/:id/fulfil -- requireRole(admin, manager,
 * regional_manager) + requirePermission('hr:write'); cross-group refused in
 * the service. The payslips screen keys its list 'hr/payroll' and Home keys
 * its REQUESTED slice ['hr/payroll', ...], so both are revalidated.
 */
export async function fulfilPayslip(requestId: string): Promise<void> {
  await api.hr.fulfilPayslip(requestId);
  await mutate(keyStartsWith('hr/payroll'));
}

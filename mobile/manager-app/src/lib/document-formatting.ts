import { formatDayLabel } from '@hotel-crm/mobile-shared/src/lib/display-dates';

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// expires_at is YYYY-MM-DD (date-only); parsing/formatting as UTC avoids a
// local-timezone off-by-one when the device's own timezone differs (same
// reasoning as lib/calendar-dates.ts's formatDay).
export function formatExpiry(expiresAt: string, lang?: string): string {
  return formatDayLabel(expiresAt.slice(0, 10), lang, { weekday: false, year: 'always' });
}

/**
 * Whether the Documents screen asks for missing documents (C10, 2026-12-20).
 *
 * The checklist is an onboarding gate: a PENDING record cannot be submitted
 * for review until it is complete (employee-management submitForReview).
 * It used to be shown to everyone with an incomplete list, so an ACTIVE
 * housekeeper -- and a manager, who never goes through document onboarding
 * and has no employment record at all -- read an amber "Please upload the
 * following missing documents" listing six identity documents (W-R1, MA-27).
 * To an App Reviewer that reads as an unfinished account. The manager's view
 * of a worker on the web still shows the full completeness badge.
 */
export function asksForMissingDocuments(
  employmentStatus: string | null | undefined,
  completeness: { is_complete: boolean; missing_categories: readonly string[] } | null | undefined
): boolean {
  return employmentStatus === 'PENDING' && !!completeness && !completeness.is_complete && completeness.missing_categories.length > 0;
}

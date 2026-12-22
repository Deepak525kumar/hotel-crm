import type { AssignmentStatus, BadgeTone } from '@hotel-crm/mobile-shared';
import i18next from 'i18next';
import { formatDateTimeLabel } from '@hotel-crm/mobile-shared/src/lib/display-dates';

/** Assignment status colour. CANCELLED and NO_SHOW are not the same fact. */
export function assignmentTone(status: string): BadgeTone {
  switch (status) {
    case 'COMPLETED':
      return 'success';
    case 'IN_PROGRESS':
      return 'primary';
    case 'NO_SHOW':
      return 'danger';
    case 'CANCELLED':
      return 'warning';
    default:
      return 'neutral';
  }
}

/**
 * The status filter chips, and the ONLY list of them.
 *
 * The assignments screen declared its own array starting with 'ASSIGNED'
 * (2026-09-23). That is not a member of `AssignmentStatus` -- the stored
 * default is CONFIRMED -- so tapping the FIRST chip 400'd the whole list.
 * Typed against `AssignmentStatus` and pinned by a test, so the next
 * invented member fails at compile time rather than in a manager's hand.
 */
export const ASSIGNMENT_STATUSES: readonly AssignmentStatus[] = [
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
  'REASSIGNED',
];

/**
 * Localised label for an assignment status.
 *
 * Every surface rendered the raw enum -- "NO_SHOW", "IN_PROGRESS" -- which is
 * a database value, not a sentence, and is English-only in an app shipped in
 * six languages. `status.*` already carried confirmed/inProgress/completed/
 * cancelled; `noShow` and `reassigned` were added across all four catalogues
 * with them (2026-09-23).
 *
 * Unknown values fall through to the raw string rather than to a blank: an
 * enum nobody has translated yet still identifies the row.
 */
export function assignmentStatusLabel(
  status: string,
  t: (key: string) => string
): string {
  switch (status) {
    case 'CONFIRMED':
      return t('status.confirmed');
    case 'IN_PROGRESS':
      return t('status.inProgress');
    case 'COMPLETED':
      return t('status.completed');
    case 'CANCELLED':
      return t('status.cancelled');
    case 'NO_SHOW':
      return t('status.noShow');
    case 'REASSIGNED':
      return t('status.reassigned');
    default:
      return status;
  }
}

/**
 * An ISO timestamp as Berlin wall-clock in the app language, e.g.
 * "20 Dec, 14:30" (owner D14/D25, 2026-12-20).
 *
 * It used to build "YYYY-MM-DD HH:mm" from the device's local getters, on the
 * reasoning that a named zone was not reliable under Hermes. The shared
 * formatter now falls back to the device zone itself if Intl refuses the
 * zone, so the screens get the owner's style without losing that guard.
 */
export function formatDateTime(iso: string, lang: string = i18next.language): string {
  return formatDateTimeLabel(iso, lang);
}

/**
 * Localised label for a WORK REQUEST status.
 *
 * Distinct enum from `AssignmentStatus` and deliberately a separate function:
 * they share CANCELLED and nothing else, and one switch covering both is how
 * a shift ends up labelled "Partially filled".
 */
export function workRequestStatusLabel(status: string, t: (key: string) => string): string {
  switch (status) {
    case 'DRAFT':
      return t('status.draft');
    case 'OPEN':
      return t('status.open');
    case 'PARTIALLY_FILLED':
      return t('status.partiallyFilled');
    case 'FILLED':
      return t('status.filled');
    case 'CANCELLED':
      return t('status.cancelled');
    case 'EXPIRED':
      return t('status.expired');
    default:
      return status;
  }
}

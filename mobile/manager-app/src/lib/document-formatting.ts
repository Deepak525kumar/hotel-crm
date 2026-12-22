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

import type { WorkerAssignment } from '@hotel-crm/mobile-shared';

export type HotelGroup = { hotelId: string; hotelName: string; rows: WorkerAssignment[] };

/**
 * Assignments under one header per hotel (owner, 2026-12-14: the list
 * needed "hotel wise options"). Hotels sort by name; inside a hotel, the
 * server's order (day, then time) is kept. A row with no hotel goes last,
 * under the dash the rest of the app uses for an unknown hotel.
 */
export function groupByHotel(rows: readonly WorkerAssignment[]): HotelGroup[] {
  const map = new Map<string, HotelGroup>();
  for (const row of rows) {
    const id = row.hotel?.id ?? row.hotel_id ?? '';
    const g = map.get(id) ?? { hotelId: id, hotelName: row.hotel?.name ?? '—', rows: [] };
    g.rows.push(row);
    map.set(id, g);
  }
  return [...map.values()].sort((a, b) => {
    if (!a.hotelId !== !b.hotelId) return a.hotelId ? -1 : 1;
    return a.hotelName.localeCompare(b.hotelName);
  });
}

/**
 * "16 Dec 2026" in the app's language, for dates away from today (start dates,
 * contract dates). Takes a YYYY-MM-DD key or an ISO timestamp, shown as its
 * Berlin calendar day.
 *
 * Found 2026-12-18 on a simulator walk-through: Profile printed the onboarding
 * date as "2026-12-16T11:38:54.796Z", and the contract screens printed raw
 * keys. The raw value comes back only if it cannot be read at all.
 */
export function longDate(value: string | null | undefined, locale: string): string {
  if (!value) return '';
  const d = new Date(value.length > 10 ? value : `${value}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Berlin' }).format(d);
}

/** "Mon 14 Dec" in the app's language; the raw day if it cannot be read. */
export function shortDay(day: string | undefined, locale: string): string {
  if (!day) return '';
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Berlin' }).format(d);
}

/** Check-in clock time in Berlin, or null before check-in. */
export function checkedInAt(row: WorkerAssignment, locale: string): string | null {
  const iso = row.attendance?.check_in_at ?? row.started_at ?? null;
  if (!iso) return null;
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }).format(new Date(iso));
}

/**
 * How a notification is presented: its icon, and the facts its payload
 * carries, as labelled rows. Owner, 2026-12-14: "the notification should be
 * openable, and after opening, they should show all the information of the
 * notification is about." The message is one sentence; the payload often
 * holds the hotel, day, room, score or the checker's note behind it, and
 * none of that was ever shown.
 *
 * Whitelisted keys only, never "every field": payloads also carry ids and
 * internal codes, which mean nothing to a housekeeper and must not be shown
 * as if they were information. Twin file in worker-app, checker-app and
 * manager-app; keep them identical.
 */

export interface DetailRow {
  /** i18n key of the label. */
  label: string;
  value: string;
}

type Symbol = { ios: string; android: string };

const ICONS: [RegExp, Symbol][] = [
  [/REWORK/, { ios: 'arrow.uturn.backward.circle.fill', android: 'replay' }],
  [/QUALITY|RATING/, { ios: 'star.circle.fill', android: 'star' }],
  [/JOB_REQUEST|WORK_REQUEST|APPLICATION/, { ios: 'briefcase.fill', android: 'work' }],
  [/ASSIGNMENT|SHIFT|CHECK_IN/, { ios: 'calendar', android: 'event' }],
  [/ATTENDANCE|NO_SHOW/, { ios: 'clock.fill', android: 'schedule' }],
  [/ABSENCE|CALENDAR/, { ios: 'bed.double.fill', android: 'hotel' }],
  [/PAYSLIP|CONTRACT|HR_/, { ios: 'doc.text.fill', android: 'description' }],
  [/ACCOUNT|EMAIL|LOGIN|ONBOARDING|CONSENT/, { ios: 'person.crop.circle.fill', android: 'person' }],
  [/HOTEL/, { ios: 'building.2.fill', android: 'apartment' }],
];

export function notificationIcon(type: string): Symbol {
  return ICONS.find(([re]) => re.test(type))?.[1] ?? { ios: 'bell.fill', android: 'notifications' };
}

// payload key -> label key. First match per label wins (hotel_name before hotel).
const FIELDS: [string, string][] = [
  ['hotel_name', 'notifications.fields.hotel'],
  ['hotel', 'notifications.fields.hotel'],
  ['day', 'notifications.fields.day'],
  ['shift_date', 'notifications.fields.day'],
  ['date', 'notifications.fields.day'],
  ['shift_start_time', 'notifications.fields.time'],
  ['room_number', 'notifications.fields.room'],
  ['room', 'notifications.fields.room'],
  ['worker_name', 'notifications.fields.person'],
  ['score', 'notifications.fields.score'],
  ['rework_notes', 'notifications.fields.note'],
  ['notes', 'notifications.fields.note'],
  ['reason', 'notifications.fields.reason'],
];

function text(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() === '' ? null : v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  // e.g. hotel: { name } in some payloads.
  if (v && typeof v === 'object' && typeof (v as { name?: unknown }).name === 'string') return (v as { name: string }).name;
  return null;
}

export function notificationDetails(data: Record<string, unknown> | undefined | null, message: string): DetailRow[] {
  if (!data) return [];
  const rows: DetailRow[] = [];
  const seen = new Set<string>();
  for (const [key, label] of FIELDS) {
    if (seen.has(label)) continue;
    const value = text(data[key]);
    // A value already spelled out in the message adds nothing as a row.
    if (value === null || (value.length > 20 && message.includes(value))) continue;
    seen.add(label);
    rows.push({ label, value: key === 'day' || key === 'shift_date' || key === 'date' ? value.slice(0, 10) : value });
  }
  const start = text(data.period_start);
  const end = text(data.period_end);
  if (start && end) rows.push({ label: 'notifications.fields.period', value: `${start.slice(0, 10)} – ${end.slice(0, 10)}` });
  return rows;
}

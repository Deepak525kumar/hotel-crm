import { notificationDetails, notificationIcon } from '@/lib/notification-view';

/** Owner 2026-12-14: an opened notification shows what it is about. */
describe('notificationDetails', () => {
  it('turns the payload facts into labelled rows', () => {
    const rows = notificationDetails(
      { hotel_name: 'Hotel Alder', day: '2026-12-14T00:00:00.000Z', room_number: '214', notes: 'Mirror streaky' },
      'A checker sent a room back.'
    );
    expect(rows).toEqual([
      { label: 'notifications.fields.hotel', value: 'Hotel Alder' },
      { label: 'notifications.fields.day', value: '2026-12-14' },
      { label: 'notifications.fields.room', value: '214' },
      { label: 'notifications.fields.note', value: 'Mirror streaky' },
    ]);
  });

  it('never shows ids or internal codes', () => {
    const rows = notificationDetails(
      { assignment_id: 'a1', rework_assignment_id: 'r1', type: 'REWORK_REQUIRED', refusal_code: 'X' },
      'm'
    );
    expect(rows).toEqual([]);
  });

  it('takes the first value per label and reads { name } objects', () => {
    const rows = notificationDetails({ hotel: { name: 'Hotel Birch' }, hotel_name: 'Hotel Alder' }, 'm');
    expect(rows).toEqual([{ label: 'notifications.fields.hotel', value: 'Hotel Alder' }]);
    expect(notificationDetails({ hotel: { name: 'Hotel Birch' } }, 'm')).toEqual([
      { label: 'notifications.fields.hotel', value: 'Hotel Birch' },
    ]);
  });

  it('shows a payslip period as one row', () => {
    expect(notificationDetails({ period_start: '2026-11-01', period_end: '2026-11-30' }, 'm')).toEqual([
      { label: 'notifications.fields.period', value: '2026-11-01 – 2026-11-30' },
    ]);
  });

  it('is empty without a payload', () => {
    expect(notificationDetails(undefined, 'm')).toEqual([]);
  });
});

describe('notificationIcon', () => {
  it('picks an icon by what the notification is about', () => {
    expect(notificationIcon('REWORK_REQUIRED').android).toBe('replay');
    expect(notificationIcon('ASSIGNMENT_CONFIRMED').android).toBe('event');
    expect(notificationIcon('HR_PAYSLIP_FULFILLED').android).toBe('description');
    expect(notificationIcon('SOMETHING_NEW').android).toBe('notifications');
  });
});

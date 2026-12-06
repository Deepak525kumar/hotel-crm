import { existsSync } from 'fs';
import { join } from 'path';

import type { Attendance, User, WorkRequest, WorkerAssignment } from '@hotel-crm/mobile-shared';
// The REAL permission matrix, imported rather than restated: a tool once
// required a token WORKER does not hold while 100+ tests passed on invented
// permissions. Every user below is built from this.
import { ROLE_PERMISSIONS } from '../../../../backend/src/config/constants';

import {
  ACTION_TOKENS,
  CALENDAR_ROUTE,
  RAISE_JOB_ROUTE,
  absenceNames,
  buildHotelDays,
  buildWeekStrip,
  canAct,
  countUnverified,
  needsAttention,
  nowHHmmInBerlin,
  placeWorkerParams,
  raiseJobParams,
  readDateParam,
  readPlacePrefill,
  readRaisePrefill,
  upcomingOpenJobRequests,
  weekKeys,
  weekTotals,
} from '@/lib/dashboard';
import { todayInBerlin } from '@/lib/today';

const mockUpdateRecord = jest.fn();
const mockFulfil = jest.fn();
const mockMutate = jest.fn();
jest.mock('@hotel-crm/mobile-shared', () => ({
  api: {
    attendance: { updateRecord: (...a: unknown[]) => mockUpdateRecord(...a) },
    hr: { fulfilPayslip: (...a: unknown[]) => mockFulfil(...a) },
  },
}));
jest.mock('swr', () => ({ mutate: (...a: unknown[]) => mockMutate(...a) }));

/**
 * The Home bands' logic, ported from frontend/lib/dashboard.ts and tested
 * with the same intent as frontend/__tests__/ManagerDashboard.test.tsx:
 * names not counts, Berlin dates, the week strip across month end and DST,
 * the thin-day rule, actions against the real permission matrix, and the
 * deep-link params a hand-edited link must not be able to corrupt.
 */

const asg = (over: Partial<WorkerAssignment> & { id: string }): WorkerAssignment => ({
  worker_id: `w-${over.id}`,
  work_request_id: null,
  status: 'CONFIRMED',
  created_at: '2026-12-01T00:00:00Z',
  hotel_id: 'h-a',
  hotel: { id: 'h-a', name: 'Adlon' } as WorkerAssignment['hotel'],
  day: '2026-12-06',
  ...over,
});
const att = (over: Partial<Attendance> & { id: string; assignment_id: string }): Attendance => ({
  worker_id: 'w',
  status: 'PRESENT',
  created_at: '2026-12-06T07:00:00Z',
  is_verified: false,
  ...over,
});
const wr = (over: Partial<WorkRequest> & { id: string }): WorkRequest => ({
  hotel_id: 'h-a',
  target_role: 'WORKER',
  position: 'Cleaner',
  workers_needed: 3,
  workers_confirmed: 1,
  shift_date: '2026-12-06',
  shift_start_time: '08:00',
  shift_end_time: '16:00',
  status: 'OPEN',
  created_at: '2026-12-01T00:00:00Z',
  ...over,
});

describe('the day, by name', () => {
  const directory = new Map([
    ['w-1', { first_name: 'Ana', last_name: 'Petrova', phone: '+49 170 1' }],
    ['w-2', { first_name: 'Ben', last_name: 'Ode', phone: '+49 170 2' }],
    ['w-3', { first_name: 'Cem', last_name: 'Yilmaz', phone: null }],
  ]);
  const rows = [
    asg({ id: '1', shift_start_time: '07:00', shift_end_time: '15:00' }),
    asg({ id: '2', shift_start_time: '09:00' }),
    asg({ id: '3', status: 'NO_SHOW', shift_start_time: '06:00' }),
    asg({ id: '4', status: 'CANCELLED' }),
    asg({ id: '5', status: 'REASSIGNED' }),
    asg({ id: '6', status: 'IN_PROGRESS', hotel_id: 'h-b', hotel: { id: 'h-b', name: 'Bristol' } as WorkerAssignment['hotel'], worker_name: 'Dora Ruiz' }),
  ];
  const attendance = [att({ id: 'a1', assignment_id: '1', status: 'LATE', check_in_at: '2026-12-06T06:10:00Z' })];

  it('groups per hotel, names each person and counts the states', () => {
    const days = buildHotelDays(rows, attendance, directory, '08:00');
    expect(days.map((d) => d.hotelName)).toEqual(['Adlon', 'Bristol']);
    const adlon = days[0];
    // CANCELLED and REASSIGNED are nobody the hotel is waiting for.
    expect(adlon.counts).toEqual({ scheduled: 3, checkedIn: 1, absent: 1, notYetIn: 1 });
    expect(adlon.people.map((p) => p.name)).toEqual(['Cem Yilmaz', 'Ana Petrova', 'Ben Ode']);
    const ana = adlon.people.find((p) => p.workerId === 'w-1')!;
    expect(ana).toMatchObject({ state: 'in', late: true, attendanceId: 'a1', verified: false });
    const cem = adlon.people.find((p) => p.workerId === 'w-3')!;
    expect(cem).toMatchObject({ state: 'absent', noShow: true });
    // The server-nested worker_name wins over the directory.
    expect(days[1].people[0]).toMatchObject({ name: 'Dora Ruiz', state: 'in' });
  });

  it('turns not-yet-in amber only once the shift has started on the Berlin clock', () => {
    const before = buildHotelDays(rows, attendance, directory, '08:59')[0];
    const after = buildHotelDays(rows, attendance, directory, '09:00')[0];
    expect(before.people.find((p) => p.workerId === 'w-2')!.overdue).toBe(false);
    expect(after.people.find((p) => p.workerId === 'w-2')!.overdue).toBe(true);
    // Tomorrow (now = null): nobody can be late yet.
    expect(buildHotelDays(rows, [], directory, null)[0].people.some((p) => p.overdue)).toBe(false);
  });

  it('opens a hotel with a gap and leaves a fully staffed one closed', () => {
    const [adlon, bristol] = buildHotelDays(rows, attendance, directory, '08:00');
    expect(needsAttention(adlon)).toBe(true);
    expect(needsAttention(bristol)).toBe(false);
  });

  it('carries a phone only from the directory', () => {
    const p = buildHotelDays(rows, attendance, directory, '08:00')[0].people;
    expect(p.find((x) => x.workerId === 'w-2')!.phone).toBe('+49 170 2');
    expect(p.find((x) => x.workerId === 'w-3')!.phone).toBeNull();
  });

  it('names the absences, unresolvable last', () => {
    expect(
      absenceNames([{ worker_id: 'w-2' }, { worker_id: 'gone' }, { worker_id: 'w-1' }], directory)
    ).toEqual(['Ana Petrova', 'Ben Ode', '—']);
  });

  it('never asks to verify an EXPECTED placeholder', () => {
    expect(
      countUnverified([
        att({ id: '1', assignment_id: '1', status: 'EXPECTED' }),
        att({ id: '2', assignment_id: '2' }),
        att({ id: '3', assignment_id: '3', is_verified: true }),
      ])
    ).toBe(1);
  });
});

describe('Berlin, never UTC or the device', () => {
  it('is already tomorrow at 23:30Z in winter', () => {
    const at = new Date('2026-12-06T23:30:00Z');
    expect(todayInBerlin(at)).toBe('2026-12-07');
    expect(nowHHmmInBerlin(at)).toBe('00:30');
  });

  it('is already tomorrow at 22:30Z in summer', () => {
    const at = new Date('2026-07-01T22:30:00Z');
    expect(todayInBerlin(at)).toBe('2026-07-02');
    expect(nowHHmmInBerlin(at)).toBe('00:30');
  });
});

describe('the week strip', () => {
  it('runs across a month end', () => {
    expect(weekKeys('2026-10-29')).toEqual([
      '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04',
    ]);
  });

  it('neither skips nor repeats a day across the DST change of 2026-10-25', () => {
    const keys = weekKeys('2026-10-22');
    expect(keys).toEqual([
      '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28',
    ]);
    expect(new Set(keys).size).toBe(7);
  });

  const days = weekKeys('2026-12-06');
  const strip = buildWeekStrip(
    [
      asg({ id: '1', day: '2026-12-06' }),
      asg({ id: '2', day: '2026-12-06' }),
      asg({ id: '3', day: '2026-12-08' }),
      asg({ id: '4', day: '2026-12-08', status: 'CANCELLED' }),
      asg({ id: '5', day: '2026-12-20' }), // outside the week
    ],
    [
      wr({ id: 'r1', shift_date: '2026-12-07' }), // 3 needed, 1 confirmed
      wr({ id: 'r2', shift_date: '2026-12-07', status: 'PARTIALLY_FILLED', workers_needed: 2, workers_confirmed: 1 }),
      wr({ id: 'r3', shift_date: '2026-12-09', status: 'FILLED' }),
      wr({ id: 'r4', shift_date: '2026-12-10', hotel_id: 'h-quiet', hotel: { id: 'h-quiet', name: 'Quiet' } }),
    ],
    days
  );

  it('counts shifts per hotel per day', () => {
    const adlon = strip.find((r) => r.hotelId === 'h-a')!;
    expect(adlon.cells.map((c) => c.scheduled)).toEqual([2, 0, 1, 0, 0, 0, 0]);
  });

  it('marks UNFILLED from open job requests, as still-needed headcount', () => {
    const adlon = strip.find((r) => r.hotelId === 'h-a')!;
    expect(adlon.cells[1].unfilled).toBe(3); // (3-1) + (2-1)
    expect(adlon.cells[3].unfilled).toBe(0); // FILLED is not a gap
  });

  it('marks EMPTY only for a hotel that has shifts on other days this week', () => {
    const adlon = strip.find((r) => r.hotelId === 'h-a')!;
    expect(adlon.cells.map((c) => c.empty)).toEqual([false, true, false, true, true, true, true]);
    const quiet = strip.find((r) => r.hotelId === 'h-quiet')!;
    expect(quiet.cells.some((c) => c.empty)).toBe(false);
    expect(quiet.cells[4].unfilled).toBe(2);
  });

  it('totals each day across hotels', () => {
    expect(weekTotals(strip, days)[1]).toEqual({ day: '2026-12-07', scheduled: 0, unfilled: 3 });
  });

  it('lists only upcoming open job requests, soonest first', () => {
    const list = upcomingOpenJobRequests(
      [
        wr({ id: 'late', shift_date: '2026-12-09' }),
        wr({ id: 'past', shift_date: '2026-12-05' }),
        wr({ id: 'early', shift_date: '2026-12-06', shift_start_time: '06:00' }),
        wr({ id: 'done', status: 'FILLED' }),
      ],
      '2026-12-06'
    );
    expect(list.map((r) => r.id)).toEqual(['early', 'late']);
  });
});

describe('who is offered an action -- the real ROLE_PERMISSIONS', () => {
  const userFor = (key: keyof typeof ROLE_PERMISSIONS): Pick<User, 'role' | 'permissions'> => ({
    role: key.toLowerCase() as User['role'],
    permissions: [...ROLE_PERMISSIONS[key]],
  });
  const staff = new Set(['ADMIN', 'MANAGER', 'REGIONAL_MANAGER']);

  it.each(Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[])(
    '%s gets each action exactly when its role is staff and it holds the token',
    (key) => {
      const user = userFor(key);
      for (const token of Object.values(ACTION_TOKENS)) {
        const expected =
          staff.has(key) && (token === undefined || ROLE_PERMISSIONS[key].includes(token));
        expect(canAct(user, token)).toBe(expected);
      }
    }
  );

  // Exact-match role strings: a gate written for 'manager' alone would have
  // left the RM looking at a locked door with no error anywhere.
  it('offers every action to regional_manager', () => {
    for (const token of Object.values(ACTION_TOKENS)) {
      expect(canAct(userFor('REGIONAL_MANAGER'), token)).toBe(true);
    }
  });

  it('withholds token-gated actions from a session that has no permissions yet', () => {
    expect(canAct({ role: 'manager' }, ACTION_TOKENS.fulfil)).toBe(false);
    expect(canAct({ role: 'manager' }, ACTION_TOKENS.raise)).toBe(false);
    expect(canAct({ role: 'manager' }, ACTION_TOKENS.verify)).toBe(true);
    expect(canAct(null)).toBe(false);
  });
});

describe('actions call the right endpoint with the right id, then revalidate', () => {
  beforeEach(() => jest.clearAllMocks());

  it('verify: PATCH /attendance/:id {is_verified: true}, then every attendance key', async () => {
    const { verifyAttendance } = await import('@/lib/dashboard-actions');
    mockUpdateRecord.mockResolvedValue({});
    await verifyAttendance('att-7');
    expect(mockUpdateRecord).toHaveBeenCalledWith('att-7', { is_verified: true });
    const match = mockMutate.mock.calls[0][0] as (k: unknown) => boolean;
    expect(match(['attendance', '2026-12-06', undefined])).toBe(true);
    expect(match(['attendance', 'att-7'])).toBe(true);
    expect(match('review-queue')).toBe(false);
  });

  it('fulfil: POST /hr/payroll/:id/fulfil, then Home’s slice and the Payslips list', async () => {
    const { fulfilPayslip } = await import('@/lib/dashboard-actions');
    mockFulfil.mockResolvedValue({});
    await fulfilPayslip('pr-3');
    expect(mockFulfil).toHaveBeenCalledWith('pr-3');
    const match = mockMutate.mock.calls[0][0] as (k: unknown) => boolean;
    expect(match('hr/payroll')).toBe(true);
    expect(match(['hr/payroll', 'REQUESTED'])).toBe(true);
    expect(match(['attendance'])).toBe(false);
  });

  it('does not revalidate when the write fails, and surfaces the failure', async () => {
    const { verifyAttendance } = await import('@/lib/dashboard-actions');
    mockUpdateRecord.mockRejectedValue(new Error('403'));
    await expect(verifyAttendance('att-1')).rejects.toThrow('403');
    expect(mockMutate).not.toHaveBeenCalled();
  });
});

describe('deep links', () => {
  it('accepts only a real calendar day (round-trip, as the web does)', () => {
    expect(readDateParam('2026-12-06')).toBe('2026-12-06');
    expect(readDateParam('2026-02-31')).toBeNull();
    expect(readDateParam('2026-13-01')).toBeNull();
    expect(readDateParam('2028-02-29')).toBe('2028-02-29');
    expect(readDateParam('2026-2-3')).toBeNull();
    expect(readDateParam(undefined)).toBeNull();
    expect(readDateParam(['2026-12-07', 'x'])).toBe('2026-12-07');
  });

  it('round-trips a gap into the raise form, dropping anything malformed', () => {
    const params = raiseJobParams({
      hotel_id: 'h-a',
      shift_date: '2026-12-06',
      shift_start_time: '07:00',
      shift_end_time: undefined,
      headcount: '1',
    });
    expect(params).toEqual({ hotel_id: 'h-a', shift_date: '2026-12-06', shift_start_time: '07:00', headcount: '1' });
    expect(readRaisePrefill(params)).toEqual({ ...params, shift_end_time: undefined });

    expect(
      readRaisePrefill({
        hotel_id: 'h-a',
        shift_date: '2026-02-31',
        shift_start_time: '7am',
        shift_end_time: '16:00',
        headcount: '0',
      })
    ).toEqual({ hotel_id: 'h-a', shift_date: undefined, shift_start_time: undefined, shift_end_time: '16:00', headcount: undefined });
    expect(readRaisePrefill({ headcount: '1000' }).headcount).toBeUndefined();
  });

  it('opens the calendar on the gap’s day with the placement sheet for its hotel', () => {
    const params = placeWorkerParams({ hotel_id: 'h-a', day: '2026-12-06' });
    expect(readPlacePrefill(params)).toEqual({ day: '2026-12-06', hotel_id: 'h-a', open: true });
    // A week cell passes only the date: the day opens, the sheet does not.
    expect(readPlacePrefill({ date: '2026-12-09' })).toEqual({ day: '2026-12-09', hotel_id: undefined, open: false });
  });

  // The route-targets test walks src/app only; these constants live in lib.
  it.each([RAISE_JOB_ROUTE, CALENDAR_ROUTE])('%s is a real screen', (route) => {
    const app = join(__dirname, '..', 'app');
    const candidates = [join(app, `${route}.tsx`), join(app, '(app)', `${route}.tsx`)];
    expect(candidates.some((f) => existsSync(f))).toBe(true);
  });
});

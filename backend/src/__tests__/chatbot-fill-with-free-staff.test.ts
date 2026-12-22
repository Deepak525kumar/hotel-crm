import { describe, it, expect, jest, beforeEach } from '@jest/globals';

/**
 * assignments.fill_with_free_staff -- "3 cleaners at East on Wednesday" with
 * no names (owner request, 2026-12-11). The tool picks free staff in
 * `prepare`, so the yes/no the manager answers already names who will be
 * placed. These tests pin what "free" means and that the model cannot choose
 * the people.
 */

type Row = {
  user_id: string;
  skills: string[];
  user: { first_name: string; last_name: string };
};

const db = {
  roster: [] as Row[],
  busy: [] as string[],
  away: [] as string[],
  ineligible: [] as string[],
};

const mockPlace = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
const mockResolveWorker = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
const mockResolveHotel = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
const mockFindRecords = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;

jest.mock('../lib/db.js', () => ({
  getPrisma: () => ({
    hotel: {
      findUnique: async () => ({ hotel_group_id: 'g1', hotel_group: { name: 'Munich Hotels' } }),
    },
    employmentRecord: { findMany: mockFindRecords },
    workerAssignment: {
      findMany: async ({ where }: any) =>
        db.busy.filter((id) => where.worker_id.in.includes(id)).map((worker_id) => ({ worker_id })),
    },
    calendarAbsence: {
      findMany: async ({ where }: any) =>
        db.away.filter((id) => where.worker_id.in.includes(id)).map((worker_id) => ({ worker_id })),
    },
  }),
}));
jest.mock('../lib/roster-scope.js', () => ({
  isWorkerEligibleForHotel: async (id: string) => !db.ineligible.includes(id),
  listEligibleWorkerIds: async () => [],
}));
jest.mock('../modules/assignments/service.js', () => ({
  assignmentService: { list: jest.fn(), placeOnCalendar: mockPlace },
  AssignmentService: class {},
}));
jest.mock('../modules/chatbot/tools/worker-reference.js', () => ({
  resolveHotelReference: mockResolveHotel,
  resolveWorkerReference: mockResolveWorker,
  describeUnresolvedHotel: (r: any) =>
    r.status === 'AMBIGUOUS' ? `More than one hotel matches "${r.query}".` : `No hotel matching "${r.query}" is in your scope.`,
  describeUnresolved: () => 'No worker matching that name is on your team.',
  refuseUnresolvedHotel: (r: any) => ({ refused: { code: 'NOT_FOUND', message: `No hotel "${r.query}"`, nextAction: 'ask_user' } }),
  refuseUnresolved: () => ({ refused: { code: 'NOT_FOUND', message: 'no worker', nextAction: 'ask_user' } }),
}));

import { fillWithFreeStaff, freeStaffFor, jobRequestChoice } from '../modules/chatbot/tools/definitions/free-staff.tools.js';
import { renderConfirmationRequest } from '../modules/chatbot/orchestrator/templates.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import type { ActorContext } from '../modules/chatbot/tools/actor.js';

const mgr = (): ActorContext =>
  ({ userId: 'mgr', role: 'manager', permissions: ROLE_PERMISSIONS['MANAGER'] ?? [],
     scope: { type: 'hotel', hotel_id: 'h1' } }) as unknown as ActorContext;

const person = (id: string, first: string, last: string, skills: string[] = []): Row => ({
  user_id: id,
  skills,
  user: { first_name: first, last_name: last },
});

const DAY = '2099-03-04';

beforeEach(() => {
  db.roster = [];
  db.busy = [];
  db.away = [];
  db.ineligible = [];
  mockPlace.mockReset();
  mockResolveWorker.mockReset();
  mockResolveHotel.mockReset();
  mockResolveHotel.mockResolvedValue({ status: 'RESOLVED', hotelId: 'h1', name: 'Hollyday IN East' });
  mockFindRecords.mockReset();
  mockFindRecords.mockImplementation(async () => db.roster);
});

const prepare = (args: Record<string, unknown>) =>
  fillWithFreeStaff.prepare!(fillWithFreeStaff.args.parse(args) as never, mgr()) as Promise<any>;

describe('who counts as free', () => {
  it('leaves out anyone on a shift, away, or not eligible at this hotel', async () => {
    db.roster = [
      person('a', 'Anna', 'Kowalski'),
      person('b', 'Ben', 'Busy'),
      person('c', 'Cara', 'Away'),
      person('d', 'Dan', 'Blocked'),
      person('e', 'Eva', 'Free'),
    ];
    db.busy = ['b'];
    db.away = ['c'];
    db.ineligible = ['d'];

    const { free } = await freeStaffFor({ hotelId: 'h1', day: DAY, role: 'WORKER' as never });
    expect(free.sort()).toEqual(['Anna Kowalski', 'Eva Free']);
  });

  it('asks the database for ACTIVE staff of the requested role in the hotel\'s own group', async () => {
    await freeStaffFor({ hotelId: 'h1', day: DAY, role: 'CHECKER' as never });
    const where = (mockFindRecords.mock.calls[0]![0] as any).where;
    expect(where).toMatchObject({
      hotel_group_id: 'g1',
      status: 'ACTIVE',
      deleted_at: null,
      user: { role: 'CHECKER', is_active: true, deleted_at: null },
    });
  });

  it('skips a person who shares a full name with anyone on the roster, busy or not', async () => {
    // The write resolves by name; two "Anna Kowalski" would refuse the batch.
    db.roster = [person('a1', 'Anna', 'Kowalski'), person('a2', 'Anna', 'Kowalski'), person('e', 'Eva', 'Free')];
    db.busy = ['a2'];
    const { free } = await freeStaffFor({ hotelId: 'h1', day: DAY, role: 'WORKER' as never });
    expect(free).toEqual(['Eva Free']);
  });

  it('narrows by skill only where skills are recorded at all', async () => {
    db.roster = [person('a', 'Anna', 'K', ['CLEANER']), person('w', 'Walt', 'W', ['WAITER'])];
    const tagged = await freeStaffFor({ hotelId: 'h1', day: DAY, role: 'WORKER' as never, skill: 'CLEANER' as never });
    expect(tagged).toMatchObject({ free: ['Anna K'], skillApplied: true });

    db.roster = [person('a', 'Anna', 'K'), person('w', 'Walt', 'W')];
    const untagged = await freeStaffFor({ hotelId: 'h1', day: DAY, role: 'WORKER' as never, skill: 'CLEANER' as never });
    expect(untagged.free.sort()).toEqual(['Anna K', 'Walt W']);
    expect(untagged.skillApplied).toBe(false);
  });
});

describe('prepare -- the pick shown in the yes/no', () => {
  it('picks exactly the requested number, all of them free, and names the real hotel', async () => {
    db.roster = ['a', 'b', 'c', 'd', 'e'].map((id) => person(id, `P${id}`, 'X'));
    db.busy = ['e'];
    const out = await prepare({ hotel_name: 'east', day: DAY, count: 3 });
    expect(out.args.hotel_name).toBe('Hollyday IN East');
    expect(out.args.picked).toHaveLength(3);
    expect(new Set(out.args.picked).size).toBe(3);
    expect(out.args.picked).not.toContain('Pe X');
  });

  it('discards any names the model tried to choose', async () => {
    db.roster = [person('a', 'Anna', 'Free')];
    const out = await prepare({ hotel_name: 'east', day: DAY, count: 1, picked: ['Mallory Chosen'] });
    expect(out.args.picked).toEqual(['Anna Free']);
  });

  it('refuses rather than delivering fewer than asked, and says who IS free', async () => {
    db.roster = [person('a', 'Anna', 'Free'), person('b', 'Ben', 'Free')];
    const out = await prepare({ hotel_name: 'east', day: DAY, count: 3 });
    expect(out.refused.message).toMatch(/Only 2 workers in Munich Hotels are free on 2099-03-04, not 3/);
    expect(out.refused.message).toMatch(/Anna Free/);
    expect(out.args).toBeUndefined();
  });

  it('refuses when nobody is free', async () => {
    db.roster = [person('a', 'Anna', 'Busy')];
    db.busy = ['a'];
    const out = await prepare({ hotel_name: 'east', day: DAY, count: 1 });
    expect(out.refused.message).toMatch(/No workers in Munich Hotels are free/);
  });

  it('refuses a day in the past before looking anyone up', async () => {
    const out = await prepare({ hotel_name: 'east', day: '2000-01-01', count: 1 });
    expect(out.refused.message).toMatch(/in the past/);
    expect(mockResolveHotel).not.toHaveBeenCalled();
  });

  it('passes close hotel names on as buttons when the hotel is not found', async () => {
    mockResolveHotel.mockResolvedValue({ status: 'NOT_FOUND', query: 'eest', suggestions: ['Hollyday IN East'] });
    const out = await prepare({ hotel_name: 'eest', day: DAY, count: 1 });
    expect(out.refused).toBeDefined();
    expect(out.options).toEqual(['Hollyday IN East']);
  });

  it('looks for checkers when asked for checkers', async () => {
    db.roster = [person('c', 'Carl', 'Check')];
    await prepare({ hotel_name: 'east', day: DAY, count: 1, staff_type: 'checker' });
    expect((mockFindRecords.mock.calls[0]![0] as any).where.user.role).toBe('CHECKER');
  });
});

describe('invoke -- what happens on Yes', () => {
  it('places exactly the picked people through the ordinary placement', async () => {
    mockResolveWorker.mockImplementation(async (name: string) => ({
      status: 'RESOLVED', workerId: `id-${name}`, fullName: name, hotelId: 'h1',
    }));
    mockPlace.mockResolvedValue({});
    const raw = await fillWithFreeStaff.invoke(
      fillWithFreeStaff.args.parse({ hotel_name: 'Hollyday IN East', day: DAY, count: 2, picked: ['Anna Free', 'Ben Free'] }) as never,
      mgr()
    );
    expect(mockPlace).toHaveBeenCalledTimes(2);
    expect(mockPlace.mock.calls.map((c) => (c[0] as any).worker_id)).toEqual(['id-Anna Free', 'id-Ben Free']);
    expect(fillWithFreeStaff.compress!(raw).summary).toBe('Put on the plan: Anna Free (2099-03-04), Ben Free (2099-03-04).');
  });

  it('writes nothing when nobody was picked', async () => {
    await fillWithFreeStaff.invoke(
      fillWithFreeStaff.args.parse({ hotel_name: 'Hollyday IN East', day: DAY, count: 2 }) as never,
      mgr()
    );
    expect(mockPlace).not.toHaveBeenCalled();
  });
});

describe('who may use it, against the real ROLE_PERMISSIONS', () => {
  it('needs staffing:write, which managers, RMs and admins hold and workers and checkers do not', () => {
    expect(fillWithFreeStaff.permission).toBe('staffing:write');
    expect(fillWithFreeStaff.tier).toBe('HIGH_RISK_WRITE');
    for (const role of ['ADMIN', 'MANAGER', 'REGIONAL_MANAGER']) {
      expect(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]).toContain('staffing:write');
    }
    for (const role of ['WORKER', 'CHECKER']) {
      expect(ROLE_PERMISSIONS[role as keyof typeof ROLE_PERMISSIONS]).not.toContain('staffing:write');
    }
  });
});

describe('the confirmation a manager reads', () => {
  it('says which hotel "east" was taken to mean, lists who was picked, and offers names instead', () => {
    const text = renderConfirmationRequest(
      'assignments.fill_with_free_staff',
      { hotel_name: 'Hollyday IN East', day: DAY, count: 2, picked: ['Anna Free', 'Ben Free'] },
      { hotelInterpreted: { typed: 'east', name: 'Hollyday IN East' }, footer: (fillWithFreeStaff.confirmFooter as () => string)() }
    );
    expect(text.split('\n')[0]).toBe('By "east" I take it you mean Hollyday IN East.');
    expect(text).toMatch(/Pick free staff and put them on the schedule:/);
    expect(text).toMatch(/Picked \(free that day\):\n {4}- Anna Free\n {4}- Ben Free/);
    expect(text).toMatch(/tap No and tell me the names -- or open a job request instead\.$/);
  });

  it('keeps the ordinary wording for every other tool', () => {
    const text = renderConfirmationRequest('assignments.place_worker', { worker_name: 'Anna', day: DAY });
    expect(text).not.toMatch(/I take it you mean/);
    expect(text).toMatch(/Tap Yes to do it, or No to stop\.$/);
  });
});

describe('the job-request choice', () => {
  it('is offered beside the Yes/No, naming the count, kind and day within the chip limit', () => {
    const [choice] = fillWithFreeStaff.confirmAlternatives!(
      fillWithFreeStaff.args.parse({ hotel_name: 'Hollyday IN East', day: DAY, count: 3, skill: 'cleaner', picked: ['A B', 'C D', 'E F'] }) as never
    );
    expect(choice).toBe('Open a job request for 3 cleaners on 2099-03-04');
    expect(jobRequestChoice({ hotel_name: 'Adler', day: DAY, count: 1 })).toBe('Open a job request for 1 worker at Adler on 2099-03-04');
  });

  it('is offered when too few are free, and when nobody is', async () => {
    db.roster = [person('a', 'Anna', 'Free')];
    const short = await prepare({ hotel_name: 'east', day: DAY, count: 3 });
    expect(short.options).toEqual(['Open a job request for 3 workers on 2099-03-04']);
    expect(short.refused.message).toMatch(/open a job request for the rest/);

    db.busy = ['a'];
    const none = await prepare({ hotel_name: 'east', day: DAY, count: 2 });
    expect(none.options).toEqual(['Open a job request for 2 workers on 2099-03-04']);
  });
});


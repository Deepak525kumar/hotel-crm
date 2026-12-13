import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockPlace = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
const mockResolve = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
const mockResolveHotel = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
const mockFree = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;

jest.mock('../modules/chatbot/tools/free-staff-pick.js', () => ({
  SKILLS: ['cleaner', 'public_service', 'kitchen_dishwasher', 'waiter'],
  SKILL_TAG: { cleaner: 'CLEANER', public_service: 'PUBLIC_SERVICE', kitchen_dishwasher: 'KITCHEN_DISHWASHER', waiter: 'WAITER' },
  freeStaffFor: mockFree,
  // Identity: which free people are picked is random in production; the
  // tests pin it so they can name who ends up on the confirmation.
  shuffle: (items: unknown[]) => [...items],
}));
jest.mock('../lib/utils.js', () => ({
  ...(jest.requireActual('../lib/utils.js') as object),
  todayInCalendarTimezone: () => '2026-12-13',
}));

jest.mock('../modules/assignments/service.js', () => ({
  assignmentService: { list: jest.fn(), placeOnCalendar: mockPlace },
  AssignmentService: class { list = jest.fn(); placeOnCalendar = mockPlace; },
}));
jest.mock('../modules/chatbot/tools/worker-reference.js', () => ({
  // The coded refusals the tools now return. Mirrors tool-errors.ts's mapping
  // so an assertion about `refusal_code` here means the same thing it does in
  // production.
  refuseUnresolved: (r: any) => ({
    refused: {
      code: r.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : r.status === 'NO_SCOPE' ? 'OUT_OF_SCOPE' : 'NOT_FOUND',
      message:
        r.status === 'AMBIGUOUS'
          ? `More than one worker matches "${r.query}": ${(r.candidates ?? []).join(', ')}. Please use a fuller name.`
          : r.status === 'NO_SCOPE'
            ? 'This can only be done by a manager assigned to a specific hotel.'
            : `No worker matching "${r.query}" is on your team.`,
      nextAction: r.status === 'NO_SCOPE' ? 'stop' : 'ask_user',
    },
  }),
  refuseUnresolvedHotel: (r: any) => ({
    refused: {
      code: r.status === 'AMBIGUOUS' ? 'AMBIGUOUS' : r.status === 'NEEDS_NAME' ? 'NEEDS_INPUT' : 'NOT_FOUND',
      message:
        r.status === 'NEEDS_NAME'
          ? 'Which hotel? Please name it, since you cover more than one.'
          : r.status === 'AMBIGUOUS'
            ? `More than one hotel matches "${r.query}".`
            : `No hotel matching "${r.query}" is in your scope.`,
      nextAction: r.status === 'NEEDS_NAME' ? 'ask_user' : r.status === 'AMBIGUOUS' ? 'ask_user' : 'ask_user',
    },
  }),
  resolveWorkerReference: mockResolve,
  resolveHotelReference: mockResolveHotel,
  describeUnresolved: (r: any) =>
    r.status === 'AMBIGUOUS' ? `More than one worker matches "${r.query}".` : `No worker matching "${r.query}" is on your team.`,
  describeUnresolvedHotel: (r: any) =>
    r.status === 'NEEDS_NAME' ? 'Which hotel? Please name it, since you cover more than one.'
    : r.status === 'AMBIGUOUS' ? `More than one hotel matches "${r.query}".`
    : `No hotel matching "${r.query}" is in your scope.`,
}));

import { placeManyOnCalendar, placeWorkerOnCalendar } from '../modules/chatbot/tools/definitions/self-service.tools.js';
import { fillWithFreeStaff } from '../modules/chatbot/tools/definitions/free-staff.tools.js';
import { isRetired } from '../modules/chatbot/tools/registry.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import type { ActorContext } from '../modules/chatbot/tools/actor.js';

/**
 * ONE TOOL FOR PUTTING STAFF ON THE PLAN (owner, 2026-12-14).
 *
 * place_worker and fill_with_free_staff were merged into place_many so the
 * model never chooses between three tools for one action. Reported from the
 * demo: "assign all workers and checkers on 14" was refused for lacking a
 * count. These tests pin each way of asking, and that the people are always
 * chosen in code before the confirmation.
 */

const mgr = (): ActorContext =>
  ({ userId: 'mgr', role: 'manager', permissions: ROLE_PERMISSIONS['MANAGER'] ?? [],
     scope: { type: 'hotel', hotel_id: 'h1' } }) as unknown as ActorContext;

type Prepared = { args: { hotel_name?: string; placements?: Array<{ worker_name: string; day: string }> } };
const prepare = (args: Record<string, unknown>) => placeManyOnCalendar.prepare!(args as never, mgr());
const message = (out: unknown) => JSON.stringify(out);

beforeEach(() => {
  jest.clearAllMocks();
  mockResolveHotel.mockResolvedValue({ status: 'RESOLVED', hotelId: 'h1', name: 'Demo Lindenhof' });
  mockFree.mockImplementation(async ({ role }: { role: string }) => ({
    groupName: 'Demo Gruppe',
    free: role === 'CHECKER' ? ['Cleo Pruefer'] : ['Ada Beispiel', 'Ben Muster'],
    skillApplied: false,
  }));
});

describe('assignments.place_many -- every way of putting staff on the plan', () => {
  it('"put Anna on Tuesday": named people pass through unchanged', async () => {
    const out = (await prepare({ placements: [{ worker_name: 'Anna', day: '2026-12-15' }] })) as Prepared;
    expect(out.args).toEqual({ placements: [{ worker_name: 'Anna', day: '2026-12-15' }] });
    expect(mockFree).not.toHaveBeenCalled();
  });

  it('"assign 2 workers on the 14th": the server picks free workers', async () => {
    const out = (await prepare({ day: '2026-12-14', count: 2 })) as Prepared;
    expect(out.args.placements).toEqual([
      { worker_name: 'Ada Beispiel', day: '2026-12-14' },
      { worker_name: 'Ben Muster', day: '2026-12-14' },
    ]);
    expect(out.args.hotel_name).toBe('Demo Lindenhof');
  });

  it('"assign all workers and checkers on 14": all free staff of both kinds, no count needed', async () => {
    const out = (await prepare({ day: '2026-12-14', all: true, staff_type: 'both' })) as Prepared;
    expect(out.args.placements!.map((p) => p.worker_name)).toEqual(['Ada Beispiel', 'Ben Muster', 'Cleo Pruefer']);
  });

  it('"assign 1 checker on Monday": only checkers', async () => {
    const out = (await prepare({ day: '2026-12-14', count: 1, staff_type: 'checker' })) as Prepared;
    expect(out.args.placements).toEqual([{ worker_name: 'Cleo Pruefer', day: '2026-12-14' }]);
  });

  it('ignores any names the model invents when it asked for a count -- it sends none, the server picks', async () => {
    const out = (await prepare({ day: '2026-12-14', count: 2 })) as Prepared;
    expect(out.args.placements!.every((p) => ['Ada Beispiel', 'Ben Muster'].includes(p.worker_name))).toBe(true);
  });

  it('says how many are free when fewer than asked, and offers a job request', async () => {
    const out = await prepare({ day: '2026-12-14', count: 3 });
    expect(message(out)).toMatch(/Only 2 workers in Demo Gruppe are free on 2026-12-14: Ada Beispiel, Ben Muster/);
    expect((out as { options?: string[] }).options?.[0]).toMatch(/^Open a job request/);
  });

  it('says so when nobody is free', async () => {
    mockFree.mockResolvedValue({ groupName: 'Demo Gruppe', free: [], skillApplied: false });
    expect(message(await prepare({ day: '2026-12-14', all: true }))).toMatch(/No workers in Demo Gruppe are free/);
  });

  it('asks for who or how many when given neither, and refuses a past day', async () => {
    expect(message(await prepare({ day: '2026-12-14' }))).toMatch(/who to put on, or how many/);
    expect(message(await prepare({ day: '2026-12-01', count: 1 }))).toMatch(/in the past/);
  });

  it('refuses "all" above 30 at once instead of quietly stopping at 30', async () => {
    mockFree.mockResolvedValue({
      groupName: 'Demo Gruppe',
      free: Array.from({ length: 31 }, (_, i) => `Person ${i}`),
      skillApplied: false,
    });
    expect(message(await prepare({ day: '2026-12-14', all: true }))).toMatch(/at most 30 at once/);
  });

  it('places the picked people on Yes through the ordinary per-person placement', async () => {
    mockResolve.mockImplementation(async (name: string) => ({
      status: 'RESOLVED', workerId: name === 'Ada Beispiel' ? 'w1' : 'w2', fullName: name, hotelId: 'h1',
    }));
    mockPlace.mockResolvedValue({ id: 'a' });
    const prepared = (await prepare({ day: '2026-12-14', count: 2 })) as Prepared;
    const out = await placeManyOnCalendar.invoke(prepared.args as never, mgr());
    expect(mockPlace).toHaveBeenCalledTimes(2);
    expect(placeManyOnCalendar.compress(out).summary).toBe(
      'Put on the plan: Ada Beispiel (2026-12-14), Ben Muster (2026-12-14).'
    );
  });

  it('retires place_worker and fill_with_free_staff, so the model sees one tool for this', () => {
    expect(isRetired(placeWorkerOnCalendar)).toBe(true);
    expect(isRetired(fillWithFreeStaff)).toBe(true);
    expect(isRetired(placeManyOnCalendar)).toBe(false);
  });

  it('describes each way of asking with an example, including German', () => {
    for (const example of [/put Anna on Tuesday/, /count=3/, /all=true/, /einplanen/, /swap_worker/]) {
      expect(placeManyOnCalendar.description).toMatch(example);
    }
  });
});

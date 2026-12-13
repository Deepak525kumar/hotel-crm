import { describe, it, expect, jest, beforeEach } from '@jest/globals';

const mockGetContractStatus = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
jest.mock('../modules/hr/service.js', () => ({
  hrService: { getContractStatus: mockGetContractStatus },
}));
const mockResolveHotel = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
const mockResolveWorker = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
const mockInScope = jest.fn() as jest.MockedFunction<(...a: any[]) => any>;
jest.mock('../modules/chatbot/tools/worker-reference.js', () => ({
  ...(jest.requireActual('../modules/chatbot/tools/worker-reference.js') as object),
  resolveHotelReference: mockResolveHotel,
  resolveWorkerReference: mockResolveWorker,
}));
jest.mock('../lib/scope.js', () => ({
  ...(jest.requireActual('../lib/scope.js') as object),
  isWorkerInReviewerScope: mockInScope,
}));

import { getMyContract } from '../modules/chatbot/tools/definitions/self-service.tools.js';
import { ROLE_PERMISSIONS } from '../config/constants.js';
import type { ActorContext } from '../modules/chatbot/tools/actor.js';

const actorFor = (role: string): ActorContext =>
  ({
    userId: `user_${role}`,
    role: role.toLowerCase(),
    permissions: ROLE_PERMISSIONS[role] ?? [],
    scope: null,
  }) as unknown as ActorContext;

const contract = (over: Partial<any> = {}) => ({
  id: 'c1',
  worker_id: 'user_WORKER',
  template_id: 'tpl_1',
  position: 'Room Attendant',
  start_date: '2026-01-15',
  end_date: '2026-12-31',
  status: 'ACTIVE',
  employment_type: 'FULL_TIME',
  scanned_document_id: 'doc_9',
  signed_scan_uploaded: true,
  ...over,
});

describe('hr.my_contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetContractStatus.mockResolvedValue(contract());
  });

  it('passes the actor id as BOTH subject and caller — that is what makes it "mine"', async () => {
    // getContractStatus's own guard (worker/checker may only view their own)
    // is then satisfied by construction, not by trusting this call site.
    await getMyContract.invoke({} as any, actorFor('WORKER'));
    expect(mockGetContractStatus).toHaveBeenCalledWith('user_WORKER', 'user_WORKER', 'worker');
  });

  it('takes no ids -- only a name, resolved inside the caller\'s own roster', () => {
    expect(getMyContract.args.safeParse({}).success).toBe(true);
    expect(getMyContract.args.safeParse({ worker_name: 'Anna' }).success).toBe(true);
    for (const bad of [{ worker_id: 'x' }, { user_id: 'x' }, { workerId: 'x' }, { anything: 1 }]) {
      expect(getMyContract.args.safeParse(bad).success).toBe(false);
    }
  });

  it('works for EVERY role — the role-conditional gate locks nobody out', async () => {
    // The route gates worker/checker on hr:contract:read-own and
    // admin/manager/RM on hr:read. Declaring either token would have denied
    // the other half; this asserts against the real ROLE_PERMISSIONS that
    // all five roles genuinely reach their own contract.
    for (const role of ['ADMIN', 'MANAGER', 'REGIONAL_MANAGER', 'CHECKER', 'WORKER']) {
      await expect(getMyContract.invoke({} as any, actorFor(role))).resolves.toBeDefined();
    }
  });

  it('confirms the OR the registry cannot express is real, not imagined', () => {
    // If this ever becomes expressible with one token, the rationale on the
    // tool should be revisited rather than left as stale justification.
    const holds = (r: string, t: string) => (ROLE_PERMISSIONS[r] ?? []).includes(t);
    expect(holds('WORKER', 'hr:contract:read-own')).toBe(true);
    expect(holds('WORKER', 'hr:read')).toBe(false);
    expect(holds('MANAGER', 'hr:read')).toBe(true);
    expect(holds('MANAGER', 'hr:contract:read-own')).toBe(false);
  });

  it('declares the same role-conditional gate the route enforces', () => {
    expect(getMyContract.tier).toBe('READ_ONLY');
    expect(getMyContract.scopeCheck).toBe('self');
    // Was `permission: null` plus a paragraph of rationale, because the
    // registry could not express an OR. requireContractReadAccess()
    // (hr/routes.ts:121-123) sends worker and checker to
    // `hr:contract:read-own` and every other role to `hr:read`; `anyOf`
    // now says so directly, so the gate is declared instead of described.
    expect(getMyContract.permission).toEqual({ anyOf: ['hr:read', 'hr:contract:read-own'] });
  });

  it('drops every internal identifier from the result', () => {
    const out = getMyContract.compress(contract());
    const json = JSON.stringify(out);
    for (const leak of ['c1', 'tpl_1', 'doc_9', 'worker_id', 'template_id', 'scanned_document_id']) {
      expect(json).not.toContain(leak);
    }
  });

  it('reports a permanent contract as such rather than as a missing date', () => {
    const out = getMyContract.compress(contract({ end_date: null }));
    expect(out.summary).toMatch(/no end date \(permanent\)/);
  });

  it('says plainly when there is no contract yet', () => {
    // A real, common state: an applicant partway through onboarding.
    const out = getMyContract.compress(null);
    expect(out.summary).toBe('No contract on file yet.');
    expect(out.data).toBeNull();
  });

  it('surfaces whether a signed copy is on file, from the combined flag', () => {
    // Must come from signed_scan_uploaded, never scanned_document_id alone —
    // the applicant's own upload path writes no Contract column.
    expect((getMyContract.compress(contract({ signed_scan_uploaded: false })).data as any).signed_copy_received).toBe(false);
    expect((getMyContract.compress(contract({ signed_scan_uploaded: true })).data as any).signed_copy_received).toBe(true);
  });
});

/*
 * Extended 2026-12-14 (owner tool audit): the manager app shows a team
 * member's contract and Orla could not. Asking about someone else is a
 * manager's read only, through their own roster and the route's scope check.
 */
describe('hr.my_contract -- a team member, for a manager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetContractStatus.mockResolvedValue(contract({ worker_id: 'w1' }));
    mockResolveHotel.mockResolvedValue({ status: 'RESOLVED', hotelId: 'h1', name: 'Demo Lindenhof' });
    mockResolveWorker.mockResolvedValue({ status: 'RESOLVED', workerId: 'w1', fullName: 'Anna Braun', hotelId: 'h1' });
    mockInScope.mockResolvedValue(true);
  });

  it('"when does Anna\'s contract end": reads that person\'s contract and says whose it is', async () => {
    const out = await getMyContract.invoke({ worker_name: 'Anna' }, actorFor('MANAGER'));
    expect(mockGetContractStatus).toHaveBeenCalledWith('w1', 'user_MANAGER', 'manager');
    expect(getMyContract.compress!(out).summary).toBe("Anna Braun's contract active, ends 2026-12-31.");
  });

  it('refuses a worker or checker asking about someone else, without reading anything', async () => {
    for (const role of ['WORKER', 'CHECKER']) {
      const out = await getMyContract.invoke({ worker_name: 'Anna' }, actorFor(role));
      expect(getMyContract.compress!(out).summary).toBe('You can only see your own contract.');
    }
    expect(mockResolveWorker).not.toHaveBeenCalled();
    expect(mockGetContractStatus).not.toHaveBeenCalled();
  });

  it("repeats the route's scope check, and refuses someone outside it", async () => {
    mockInScope.mockResolvedValue(false);
    const out = await getMyContract.invoke({ worker_name: 'Anna' }, actorFor('REGIONAL_MANAGER'));
    expect(getMyContract.compress!(out).summary).toBe('Anna Braun is not on your team.');
    expect(mockGetContractStatus).not.toHaveBeenCalled();
  });

  it('carries an unknown name through as the resolver\'s refusal', async () => {
    mockResolveWorker.mockResolvedValue({ status: 'NOT_FOUND', query: 'Zed' });
    const out = await getMyContract.invoke({ worker_name: 'Zed' }, actorFor('MANAGER'));
    expect(getMyContract.compress!(out).summary).toMatch(/Zed/);
    expect(mockGetContractStatus).not.toHaveBeenCalled();
  });

  it('says plainly when the team member has no contract yet', async () => {
    mockGetContractStatus.mockResolvedValue(null);
    const out = await getMyContract.invoke({ worker_name: 'Anna' }, actorFor('ADMIN'));
    expect(getMyContract.compress!(out).summary).toBe('Anna Braun has no contract on file yet.');
    expect(mockInScope).not.toHaveBeenCalled();
  });
});

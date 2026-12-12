import { api, ApiError, setAccessToken } from '@/lib/api';

/**
 * The room-board client must hit the exact routes in
 * backend/src/modules/housekeeping/routes.ts and v1/index.ts (/features):
 * a wrong verb or path is a 404 on a device and nothing here would notice.
 */
const mockFetch = jest.fn();
globalThis.fetch = mockFetch as typeof globalThis.fetch;

function res(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    headers: { get: () => null },
  } as unknown as Response;
}
const ok = (data: unknown) => res(200, { status: 'success', data });

beforeEach(() => {
  mockFetch.mockReset();
  setAccessToken('tok');
});

function call(i = 0): [string, RequestInit] {
  return mockFetch.mock.calls[i] as [string, RequestInit];
}

describe('room board client', () => {
  it('reads the public feature switches', async () => {
    mockFetch.mockResolvedValueOnce(ok({ room_board: true }));
    await expect(api.features()).resolves.toEqual({ room_board: true });
    expect(call()[0]).toMatch(/\/features$/);
  });

  it('reads the board with and without params', async () => {
    mockFetch.mockResolvedValue(ok({ hotel: null, day: '2026-12-13', hotels: [], floors: [] }));
    await api.housekeeping.board();
    expect(call(0)[0]).toMatch(/\/housekeeping\/board$/);
    await api.housekeeping.board({ hotel_id: 'h 1', day: '2026-12-13' });
    expect(call(1)[0]).toMatch(/\/housekeeping\/board\?hotel_id=h\+1&day=2026-12-13$/);
  });

  it.each([
    ['start', () => api.housekeeping.start('room/1'), 'POST', '/housekeeping/rooms/room%2F1/start'],
    ['cancel', () => api.housekeeping.cancel('room/1'), 'POST', '/housekeeping/rooms/room%2F1/cancel'],
    ['finish', () => api.housekeeping.finish('room/1'), 'POST', '/housekeeping/rooms/room%2F1/finish'],
  ])('%s posts to the room route', async (_n, fn, method, path) => {
    mockFetch.mockResolvedValueOnce(ok({ room_day_id: 'd', cleaning_status: 'IN_PROGRESS' }));
    await fn();
    expect(call()[0].endsWith(path)).toBe(true);
    expect(call()[1].method).toBe(method);
  });

  it('sets DND with a strict body (no worker id, no day)', async () => {
    mockFetch.mockResolvedValueOnce(ok({ room_day_id: 'd', cleaning_status: 'DND' }));
    await api.housekeeping.setStatus('r1', { status: 'DND' });
    expect(call()[0]).toMatch(/\/housekeeping\/rooms\/r1\/status$/);
    expect(call()[1].method).toBe('PATCH');
    expect(JSON.parse(String(call()[1].body))).toEqual({ status: 'DND' });
  });

  it('surfaces the server’s claim conflict message verbatim', async () => {
    mockFetch.mockResolvedValueOnce(
      res(409, { status: 'error', error: { code: 'CONFLICT', message: 'Room 214 is already being cleaned by Jonas Keller' } })
    );
    const err = await api.housekeeping.start('r1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).message).toBe('Room 214 is already being cleaned by Jonas Keller');
    expect((err as ApiError).isFallbackMessage).toBe(false);
  });
});

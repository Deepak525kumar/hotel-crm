import { api, setAccessToken, setRefreshToken, setOnTokenRefreshed, setOnAuthFailure } from '@/lib/api';

// A3 / App Store 5.1.1(v), owner D2+D21, 2026-12-23. The in-app "Delete account"
// row calls this; the URL and verb are the contract the backend route serves.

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

beforeEach(() => {
  mockFetch.mockReset();
  setAccessToken('tok');
  setRefreshToken(null);
  setOnTokenRefreshed(async () => {});
  setOnAuthFailure(async () => {});
});

describe('api.users.requestDeletion', () => {
  it('POSTs to /users/me/deletion-request with an empty object when no reason is given', async () => {
    mockFetch.mockResolvedValueOnce(
      res(201, {
        status: 'success',
        data: { id: 'r1', status: 'REQUESTED', reason: null, created_at: '2026-12-23T10:00:00Z', completed_at: null, user: {} },
      }),
    );

    const result = await api.users.requestDeletion();

    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/users\/me\/deletion-request$/);
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{}');
    expect(result.status).toBe('REQUESTED');
  });

  it('sends the reason when one is given', async () => {
    mockFetch.mockResolvedValueOnce(res(201, { status: 'success', data: { id: 'r1', status: 'REQUESTED' } }));

    await api.users.requestDeletion('Leaving the job');

    const [, init] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ reason: 'Leaving the job' });
  });
});

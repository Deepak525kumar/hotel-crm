import { api } from '@hotel-crm/mobile-shared/src/lib/api';

/**
 * D9 (2026-12-20; MA-9 / RM-A2): "open requests" is the server's definition,
 * asked for with live=true. Home and the Requests list's "Open requests"
 * filter both send it; any other status filter sends no live flag.
 */
const mockFetch = jest.fn();
globalThis.fetch = mockFetch as typeof globalThis.fetch;
const ok = { ok: true, status: 200, json: () => Promise.resolve({ data: [] }), headers: { get: () => null } } as unknown as Response;
const sent = () => new URL(String(mockFetch.mock.calls[0]![0]), 'https://x.invalid').searchParams;

beforeEach(() => {
  mockFetch.mockReset();
  mockFetch.mockResolvedValue(ok);
});

describe('workRequests.list live', () => {
  it('sends live=true and no status when asked for open requests', async () => {
    await api.workRequests.list({ live: true, per_page: 100 });
    expect(sent().get('live')).toBe('true');
    expect(sent().getAll('status')).toEqual([]);
  });

  it('sends no live flag for an ordinary status filter', async () => {
    await api.workRequests.list({ status: 'FILLED' });
    expect(sent().get('live')).toBeNull();
    expect(sent().getAll('status')).toEqual(['FILLED']);
  });
});

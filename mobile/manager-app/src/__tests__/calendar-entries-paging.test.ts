import { api, CALENDAR_PAGE_SIZE } from '@hotel-crm/mobile-shared/src/lib/api';

/**
 * CAL-1 (2026-12-20 full-traversal audit): the manager calendar read one page
 * of 100 placements, newest day first, and showed "Nothing scheduled" for every
 * day not on it. rm2's six-week grid held 521; page one was 22-26 Dec, so
 * today was empty. Every page must be read.
 */
const mockFetch = jest.fn();
globalThis.fetch = mockFetch as typeof globalThis.fetch;

function page(rows: unknown[]): Response {
  return { ok: true, status: 200, json: () => Promise.resolve({ data: rows }), headers: { get: () => null } } as unknown as Response;
}
const entries = (n: number, start: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `e${start + i}`, day: start + i === 520 ? '2026-12-20' : '2026-12-26' }));

describe('assignments.calendarEntries paging', () => {
  beforeEach(() => mockFetch.mockReset());

  it('reads every page of a 521-placement grid, so today (on the last page) is there', async () => {
    for (let p = 0; p < 5; p++) mockFetch.mockResolvedValueOnce(page(entries(CALENDAR_PAGE_SIZE, p * 100)));
    mockFetch.mockResolvedValueOnce(page(entries(21, 500)));

    const all = await api.assignments.calendarEntries({ from: '2026-11-23', to: '2027-01-03', hotelId: 'h1' });

    expect(all).toHaveLength(521);
    expect(all.some((e) => (e as { day: string }).day === '2026-12-20')).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(6);
    const pages = mockFetch.mock.calls.map((c) => new URL(String(c[0]), 'https://x.invalid').searchParams.get('page'));
    expect(pages).toEqual(['1', '2', '3', '4', '5', '6']);
    const first = new URL(String(mockFetch.mock.calls[0]![0]), 'https://x.invalid').searchParams;
    expect(first.get('per_page')).toBe('100');
    expect(first.get('hotel_id')).toBe('h1');
  });

  it('stops after one request when the first page is short', async () => {
    mockFetch.mockResolvedValueOnce(page(entries(3, 0)));
    expect(await api.assignments.calendarEntries({ from: '2026-12-01', to: '2026-12-31' })).toHaveLength(3);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('asks for exactly one extra page when the total is an exact multiple of the page size', async () => {
    mockFetch.mockResolvedValueOnce(page(entries(CALENDAR_PAGE_SIZE, 0))).mockResolvedValueOnce(page([]));
    expect(await api.assignments.calendarEntries({ from: '2026-12-01', to: '2026-12-31' })).toHaveLength(100);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

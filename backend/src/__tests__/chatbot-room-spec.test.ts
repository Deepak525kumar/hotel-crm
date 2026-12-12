import { describe, it, expect } from '@jest/globals';
import { compactRooms, resolveRoomSpec, type SpecRoom } from '../modules/chatbot/tools/room-spec.js';

// Fictional hotel: 101-112 on "1. OG", 201-205 on "2. OG", a named lobby.
const ROOMS: SpecRoom[] = [
  ...Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, number: String(101 + i), floor: '1. OG' })),
  ...Array.from({ length: 5 }, (_, i) => ({ id: `b${i}`, number: String(201 + i), floor: '2. OG' })),
  { id: 'l', number: 'Lobby West', floor: 'EG' },
];
const nums = (spec: string) => resolveRoomSpec(spec, ROOMS).rooms.map((r) => r.number);

describe('resolveRoomSpec', () => {
  it('reads ranges, lists, German "bis" and "und"', () => {
    expect(nums('101-103, 201')).toEqual(['101', '102', '103', '201']);
    expect(nums('101 bis 103 und 205')).toEqual(['101', '102', '103', '205']);
    expect(nums('101 – 102')).toEqual(['101', '102']);
  });

  it('takes a whole floor by its name or by "floor N"', () => {
    expect(nums('2. OG')).toHaveLength(5);
    expect(nums('2.og')).toHaveLength(5);
    expect(nums('floor 2')).toHaveLength(5);
    expect(nums('Etage 1')).toHaveLength(12);
  });

  it('keeps a named room whole', () => {
    expect(nums('Lobby West')).toEqual(['Lobby West']);
  });

  it('names what does not exist instead of dropping it', () => {
    expect(resolveRoomSpec('110-115, 999, Bar', ROOMS)).toEqual({
      rooms: expect.arrayContaining([expect.objectContaining({ number: '110' })]),
      unknown: ['113-115', '999', 'Bar'],
    });
  });

  it('folds back to exactly the rooms it came from', () => {
    const picked = resolveRoomSpec('101-105, 107, 201-202, Lobby West', ROOMS).rooms;
    const shown = compactRooms(picked, ROOMS);
    // A pair stays as two numbers; three or more fold into a range.
    expect(shown).toBe('101-105, 107, 201, 202, Lobby West');
    expect(resolveRoomSpec(shown, ROOMS).rooms.map((r) => r.id).sort()).toEqual(picked.map((r) => r.id).sort());
  });
});

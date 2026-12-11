import { describe, expect, it } from 'vitest';
import { DeskAllocator, DESK_SLOTS } from './layout';

describe('DeskAllocator', () => {
  it('gives unique desks, reuses freed, overflows to undefined', () => {
    const a = new DeskAllocator();
    expect(DESK_SLOTS.dev.length).toBeGreaterThanOrEqual(10);
    const got = Array.from({ length: DESK_SLOTS.dev.length }, (_, i) => a.alloc('dev', `a${i}`)!);
    expect(new Set(got.map((s) => s.index)).size).toBe(got.length);
    expect(a.alloc('dev', 'extra')).toBeUndefined();
    a.free('a3');
    expect(a.alloc('dev', 'extra')?.index).toBe(got[3].index);
    expect(a.alloc('dev', 'extra')).toBe(a.get('extra'));
  });
  it('rooms are independent', () => {
    const a = new DeskAllocator();
    expect(a.alloc('pm', 'x')?.room).toBe('pm');
    expect(a.alloc('library', 'y')).toBeUndefined();
  });
});

import { ROOM_BY_ID, buildOfficeGrid } from './layout';
import { findPath } from './pathfinding';
describe('GitHub xonasi', () => {
  it('stoli va eshigidan o‘tish mumkin; dev eshigidan yo‘l bor', () => {
    const g = buildOfficeGrid(); const d = ROOM_BY_ID.git.doors[0]; const seat = DESK_SLOTS.git[0].seat;
    expect(findPath(g, d.entrance, seat)).not.toBeNull();
    expect(findPath(g, ROOM_BY_ID.dev.doors[0].entrance, d.entrance)).not.toBeNull();
    expect(findPath(g, ROOM_BY_ID.git.doors[0].inside, ROOM_BY_ID.server.doors[0].entrance)).not.toBeNull();
  });
});

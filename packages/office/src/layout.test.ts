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

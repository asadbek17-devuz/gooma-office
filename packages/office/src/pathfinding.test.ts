import { describe, expect, it } from 'vitest';
import { buildGrid, findPath, nearestFreePoint, walkableAt, type Point } from './pathfinding';
import { ROOMS, buildOfficeGrid, DESK_SLOTS, LIBRARY_SPOTS } from './layout';

describe('findPath', () => {
  const g = buildGrid(100, 100, 10, [{ x: 45, y: 0, w: 10, h: 100 }], [{ x: 40, y: 70, w: 20, h: 20 }]);
  it('routes through the door gap', () => {
    const p = findPath(g, { x: 15, y: 15 }, { x: 85, y: 15 })!;
    expect(p).not.toBeNull();
    expect(p.some((q) => q.y > 60)).toBe(true);
    for (const q of p) expect(walkableAt(g, q)).toBe(true);
  });
  it('returns null when sealed', () => {
    const s = buildGrid(100, 100, 10, [{ x: 45, y: 0, w: 10, h: 100 }]);
    expect(findPath(s, { x: 15, y: 15 }, { x: 85, y: 15 })).toBeNull();
  });
  it('snaps blocked goal and handles same cell', () => {
    const p = findPath(g, { x: 15, y: 15 }, { x: 50, y: 20 })!;
    expect(walkableAt(g, p[p.length - 1])).toBe(true);
    expect(findPath(g, { x: 15, y: 15 }, { x: 15, y: 15 })).toEqual([]);
  });
});

describe('office grid', () => {
  const g = buildOfficeGrid();
  const origin: Point = { x: 500, y: 372 };
  it('every desk seat and door is reachable', () => {
    for (const r of ROOMS) for (const d of r.doors) expect(findPath(g, origin, d.entrance)).not.toBeNull();
    for (const s of Object.values(DESK_SLOTS).flat()) {
      const p = findPath(g, origin, s.seat);
      expect(p, `${s.room}#${s.index}`).not.toBeNull();
      expect(walkableAt(g, s.seat)).toBe(true);
    }
    for (const s of LIBRARY_SPOTS) expect(findPath(g, origin, s)).not.toBeNull();
  });
  it('architecture room: desks, board and library split reachable', () => {
    expect(DESK_SLOTS.architecture.length).toBe(2);
    for (const id of ['architecture', 'library'] as const) {
      const r = ROOMS.find((x) => x.id === id)!;
      for (const d of r.doors) expect(findPath(g, origin, d.inside)).not.toBeNull();
    }
    expect(findPath(g, DESK_SLOTS.architecture[0].seat, DESK_SLOTS.dev[0].seat)).not.toBeNull();
  });
  it('rooms are walled (path from pm to dev uses doors)', () => {
    const p = findPath(g, DESK_SLOTS.pm[0].seat, DESK_SLOTS.dev[0].seat)!;
    expect(p.length).toBeGreaterThan(1);
  });
});

describe('nearestFreePoint', () => {
  const g = buildGrid(200, 200, 10, []);
  it('keeps free target, otherwise picks a free tile nearby', () => {
    const t = { x: 100, y: 100 };
    expect(nearestFreePoint(g, t, [])).toEqual(t);
    const p = nearestFreePoint(g, t, [{ x: 100, y: 100 }, { x: 105, y: 100 }]);
    expect(Math.hypot(p.x - 100, p.y - 100)).toBeGreaterThanOrEqual(28);
    expect(walkableAt(g, p)).toBe(true);
  });
});

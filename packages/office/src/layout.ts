import type { RoomId } from '@gooma/shared';
import { buildGrid, type Grid, type Point, type Rect } from './pathfinding';

export const SCENE_W = 1060;
export const SCENE_H = 620;
export const CELL = 4;
export const WALL = 4; // devor qalinligi (px) — yo'lak (16px) ichidan o'tish uchun ingichka

export interface Door { rect: Rect; entrance: Point; inside: Point }
export interface RoomDef { id: RoomId; label: string; rect: Rect; dashed?: boolean; doors: Door[] }

function bottomDoor(r: Rect, cx: number): Door {
  return { rect: { x: cx - 22, y: r.y + r.h - 6, w: 44, h: 12 }, entrance: { x: cx, y: r.y + r.h }, inside: { x: cx, y: r.y + r.h - 28 } };
}
function rightDoor(r: Rect, cy: number): Door {
  return { rect: { x: r.x + r.w - 6, y: cy - 22, w: 12, h: 44 }, entrance: { x: r.x + r.w, y: cy }, inside: { x: r.x + r.w - 28, y: cy } };
}
function topDoor(r: Rect, cx: number): Door {
  return { rect: { x: cx - 22, y: r.y - 6, w: 44, h: 12 }, entrance: { x: cx, y: r.y }, inside: { x: cx, y: r.y + 28 } };
}
const R = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

const dev = R(16, 16, 560, 300), pm = R(592, 16, 220, 190), reception = R(828, 16, 216, 190);
const server = R(592, 222, 220, 190), security = R(828, 222, 216, 190), testlab = R(16, 332, 360, 272), arch = R(392, 428, 252, 176), gitRoom = R(392, 332, 184, 84), library = R(660, 428, 384, 176);

export const ROOMS: RoomDef[] = [
  { id: 'dev', label: 'Dasturchilar zali', rect: dev, doors: [bottomDoor(dev, 472)] },
  { id: 'pm', label: 'PM kabineti', rect: pm, doors: [bottomDoor(pm, 712)] },
  { id: 'reception', label: 'Qabulxona', rect: reception, doors: [bottomDoor(reception, 922)] },
  { id: 'server', label: 'Server xonasi', rect: server, doors: [bottomDoor(server, 712)] },
  { id: 'security', label: 'Xavfsizlik', rect: security, doors: [bottomDoor(security, 922)] },
  { id: 'testlab', label: 'Test laboratoriyasi', rect: testlab, doors: [rightDoor(testlab, 492)] },
  { id: 'architecture', label: 'Arxitektura xonasi', rect: arch, doors: [topDoor(arch, 462)] },
  { id: 'git', label: 'GitHub', rect: gitRoom, doors: [bottomDoor(gitRoom, 540)] },
  { id: 'library', label: 'Kutubxona · MD xonasi', rect: library, dashed: true, doors: [topDoor(library, 922), topDoor(library, 760)] },
];
export const ROOM_BY_ID = Object.fromEntries(ROOMS.map((r) => [r.id, r])) as Record<RoomId, RoomDef>;

// ───────────── Mebellar ─────────────
export const RACKS: Rect[] = [0, 1, 2, 3].map((i) => R(612 + i * 44, 258, 36, 56));
export const PLANTS: Point[] = [{ x: 552, y: 290 }, { x: 40, y: 292 }, { x: 790, y: 176 }, { x: 1020, y: 176 }, { x: 346, y: 578 }, { x: 1020, y: 452 }, { x: 790, y: 388 }];
export const LECTERN = R(817, 480, 70, 34);
export const ARCH_BOARD = R(490, 462, 140, 50);
export const LIBRARY_SHELVES: Rect[] = [0, 1, 2, 3].map((i) => R(680 + i * 92, 580, 80, 18));
export const LIBRARY_SPOTS: Point[] = [{ x: 852, y: 540 }, { x: 812, y: 540 }, { x: 892, y: 540 }, { x: 780, y: 510 }, { x: 930, y: 510 }, { x: 852, y: 562 }];
export const WHITEBOARD = R(706, 34, 96, 46);
export const TESTLAB_SHELF = R(36, 362, 320, 20);
export const SECURITY_SCREENS = R(852, 246, 168, 26);

// ───────────── Stollar ─────────────
export interface DeskSlot { room: RoomId; index: number; rect: Rect; seat: Point }
const DESK_W = 70, DESK_H = 28, SEAT_DY = DESK_H + 24;

function slots(room: RoomId, pts: Array<[number, number]>): DeskSlot[] {
  return pts.map(([x, y], index) => ({ room, index, rect: R(x, y, DESK_W, DESK_H), seat: { x: x + DESK_W / 2, y: y + SEAT_DY } }));
}
const rowPts = (xs: number[], y: number): Array<[number, number]> => xs.map((x) => [x, y]);

export const DESK_SLOTS: Record<RoomId, DeskSlot[]> = {
  dev: slots('dev', [...rowPts([0, 1, 2, 3, 4].map((i) => 36 + i * 108), 60), ...rowPts([0, 1, 2, 3, 4].map((i) => 36 + i * 108), 190)]),
  pm: slots('pm', rowPts([612, 712], 100)),
  reception: slots('reception', rowPts([848, 948], 70)),
  server: slots('server', rowPts([612, 712], 340)),
  security: slots('security', rowPts([848, 948], 330)),
  testlab: slots('testlab', [...rowPts([40, 150, 260], 430), ...rowPts([40, 150, 260], 520)]),
  architecture: slots('architecture', [[440, 520], [540, 520]]),
  git: slots('git', [[492, 352]]),
  library: [],
};

/** Xona ichida stol ajratish (dinamik). Stollar tugasa undefined. */
export class DeskAllocator {
  private byAgent = new Map<string, DeskSlot>();
  private taken = new Map<string, string>(); // `${room}:${i}` -> agentId
  alloc(room: RoomId, agentId: string): DeskSlot | undefined {
    const ex = this.byAgent.get(agentId);
    if (ex) return ex;
    for (const s of DESK_SLOTS[room]) {
      const k = `${room}:${s.index}`;
      if (!this.taken.has(k)) { this.taken.set(k, agentId); this.byAgent.set(agentId, s); return s; }
    }
    return undefined;
  }
  free(agentId: string): void {
    const s = this.byAgent.get(agentId);
    if (!s) return;
    this.taken.delete(`${s.room}:${s.index}`);
    this.byAgent.delete(agentId);
  }
  get(agentId: string): DeskSlot | undefined { return this.byAgent.get(agentId); }
}

// ───────────── Yurish to'ri ─────────────
function wallRects(r: Rect): Rect[] {
  const t = WALL;
  return [R(r.x - t / 2, r.y - t / 2, r.w + t, t), R(r.x - t / 2, r.y + r.h - t / 2, r.w + t, t), R(r.x - t / 2, r.y - t / 2, t, r.h + t), R(r.x + r.w - t / 2, r.y - t / 2, t, r.h + t)];
}
export function furnitureBlockers(): Rect[] {
  const pad = (r: Rect, p: number): Rect => R(r.x - p, r.y - p, r.w + 2 * p, r.h + 2 * p);
  return [
    ...Object.values(DESK_SLOTS).flat().map((s) => pad(s.rect, 2)),
    ...RACKS, LECTERN, ARCH_BOARD, ...LIBRARY_SHELVES, ...PLANTS.map((p) => R(p.x - 9, p.y - 9, 18, 18)),
  ];
}
export function buildOfficeGrid(): Grid {
  const walls = ROOMS.flatMap((r) => wallRects(r.rect));
  const doors = ROOMS.flatMap((r) => r.doors.map((d) => d.rect));
  // Eshiklar faqat devorni ochadi, mebelni emas — mebel alohida qo'shiladi.
  const g = buildGrid(SCENE_W, SCENE_H, CELL, walls, doors);
  const f = buildGrid(SCENE_W, SCENE_H, CELL, furnitureBlockers());
  for (let i = 0; i < g.blocked.length; i++) if (f.blocked[i]) g.blocked[i] = 1;
  return g;
}

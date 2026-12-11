import { Container, Graphics } from 'pixi.js';
import { hexNum, makeText } from './bubble';
import {
  ARCH_BOARD, LECTERN, LIBRARY_SHELVES, PLANTS, RACKS, ROOMS, SCENE_H, SCENE_W, SECURITY_SCREENS, TESTLAB_SHELF, WHITEBOARD,
  type DeskSlot, type RoomDef,
} from './layout';
import type { Rect } from './pathfinding';

const C = { floor: 0x1a1613, plank: 0x1f1a16, room: 0x0f0e0d, border: 0x3a332d, orange: 0xff5a1f, desk: 0x6b4a33, deskShadow: 0x3e2a1d, plant: 0x2f6b45 };

export function drawFloor(): Graphics {
  const g = new Graphics().rect(0, 0, SCENE_W, SCENE_H).fill(C.floor);
  for (let y = 0, row = 0; y < SCENE_H; y += 22, row++) {
    g.rect(0, y, SCENE_W, 1.5).fill(C.plank);
    for (let x = (row % 2) * 70; x < SCENE_W; x += 140) g.rect(x, y, 1.5, 22).fill(C.plank);
  }
  return g;
}

function dashedRect(g: Graphics, r: Rect, dash = 10, gap = 7): void {
  const edge = (x1: number, y1: number, x2: number, y2: number) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    for (let d = 0; d < len; d += dash + gap) {
      const e = Math.min(d + dash, len);
      g.moveTo(x1 + ((x2 - x1) * d) / len, y1 + ((y2 - y1) * d) / len).lineTo(x1 + ((x2 - x1) * e) / len, y1 + ((y2 - y1) * e) / len);
    }
  };
  edge(r.x, r.y, r.x + r.w, r.y); edge(r.x + r.w, r.y, r.x + r.w, r.y + r.h);
  edge(r.x + r.w, r.y + r.h, r.x, r.y + r.h); edge(r.x, r.y + r.h, r.x, r.y);
  g.stroke({ width: 2, color: C.border });
}

function drawRoom(room: RoomDef): Container {
  const c = new Container();
  const r = room.rect;
  const g = new Graphics().roundRect(r.x, r.y, r.w, r.h, 10).fill({ color: C.room, alpha: 0.85 });
  if (room.dashed) dashedRect(g, r);
  else g.roundRect(r.x, r.y, r.w, r.h, 10).stroke({ width: 2, color: C.border });
  c.addChild(g);
  // eshiklar — devordagi bo'shliq
  const doors = new Graphics();
  for (const d of room.doors) doors.rect(d.rect.x, d.rect.y, d.rect.w, d.rect.h).fill(C.floor);
  c.addChild(doors);
  const label = makeText(room.label.toUpperCase(), 9.5, 0x0f0e0d, { fontWeight: '800', letterSpacing: 1 });
  const pw = label.width + 16;
  const plaque = new Graphics().roundRect(r.x + 10, r.y + 10, pw, 18, 5).fill(C.orange);
  label.position.set(r.x + 18, r.y + 14);
  c.addChild(plaque, label);
  return c;
}

function plant(p: { x: number; y: number }): Graphics {
  return new Graphics()
    .ellipse(p.x, p.y + 8, 9, 3).fill({ color: 0x000000, alpha: 0.35 })
    .roundRect(p.x - 6, p.y, 12, 9, 2).fill(0x5a3b28)
    .circle(p.x, p.y - 3, 7).fill(C.plant).circle(p.x - 6, p.y, 5).fill(0x3a7d54).circle(p.x + 6, p.y - 1, 5).fill(0x275a39);
}

export interface Furniture { container: Container; update(t: number): void }

export function drawFurniture(): Furniture {
  const container = new Container();
  const blinkers: Array<{ g: Graphics; phase: number; rate: number }> = [];
  for (const room of ROOMS) container.addChild(drawRoom(room));

  // server racklar
  for (const r of RACKS) {
    container.addChild(new Graphics().rect(r.x + 2, r.y + 4, r.w, r.h).fill({ color: 0x000000, alpha: 0.4 }).roundRect(r.x, r.y, r.w, r.h, 3).fill(0x24201c).stroke({ width: 1, color: 0x4a423b }));
    for (let i = 0; i < 5; i++) {
      const y = r.y + 5 + i * 10;
      container.addChild(new Graphics().roundRect(r.x + 4, y, r.w - 8, 7, 1.5).fill(0x14110f));
      for (let j = 0; j < 3; j++) {
        const led = new Graphics().circle(r.x + 9 + j * 5, y + 3.5, 1.5).fill([0x4fd18b, 0x7fb2ff, 0xffc861][(i + j) % 3]);
        container.addChild(led);
        blinkers.push({ g: led, phase: Math.random() * 6, rate: 2 + Math.random() * 5 });
      }
    }
  }
  // PM doskasi + stikerlar
  const wb = WHITEBOARD;
  container.addChild(new Graphics().roundRect(wb.x, wb.y, wb.w, wb.h, 3).fill(0xe9e6df).stroke({ width: 3, color: 0x4a423b }));
  const stick = [0xffc861, 0xff8a5c, 0x7fb2ff, 0x4fd18b, 0xc9a2ff, 0xffc861];
  stick.forEach((col, i) => container.addChild(new Graphics().rect(wb.x + 6 + (i % 3) * 30, wb.y + 6 + Math.floor(i / 3) * 20, 24, 16).fill(col).rect(wb.x + 9 + (i % 3) * 30, wb.y + 10 + Math.floor(i / 3) * 20, 14, 1.5).fill({ color: 0x000000, alpha: 0.35 })));
  // xavfsizlik ekranlari
  const sc = SECURITY_SCREENS;
  for (let i = 0; i < 4; i++) container.addChild(new Graphics().roundRect(sc.x + i * 43, sc.y, 38, sc.h, 3).fill(0x14110f).stroke({ width: 1, color: 0x4a423b }).rect(sc.x + i * 43 + 4, sc.y + 5, 30, 2).fill(0xc9a2ff).rect(sc.x + i * 43 + 4, sc.y + 11, 18, 2).fill(0x6b6560));
  // test lab qurilmalar tokchasi
  const sh = TESTLAB_SHELF;
  container.addChild(new Graphics().roundRect(sh.x, sh.y, sh.w, sh.h, 3).fill(C.deskShadow).stroke({ width: 1, color: C.desk }));
  for (let i = 0; i < 12; i++) {
    const x = sh.x + 8 + i * 26;
    if (i % 3 === 2) container.addChild(new Graphics().roundRect(x, sh.y + 5, 18, 11, 1.5).fill(0x2a2623).rect(x + 2, sh.y + 7, 14, 6).fill(0x4fd18b));
    else container.addChild(new Graphics().roundRect(x + 3, sh.y + 2, 9, 16, 2).fill(0x1b1917).stroke({ width: 1, color: 0x6b6560 }).rect(x + 5, sh.y + 5, 5, 8).fill(i % 2 ? 0x7fb2ff : 0x4fd18b));
  }
  // kutubxona: javonlar + lektern
  for (const r of LIBRARY_SHELVES) {
    container.addChild(new Graphics().roundRect(r.x, r.y, r.w, r.h, 2).fill(C.deskShadow).stroke({ width: 1, color: C.desk }));
    for (let x = r.x + 4, i = 0; x < r.x + r.w - 6; x += 7, i++) container.addChild(new Graphics().rect(x, r.y + 3 + (i % 3), 5, r.h - 6 - (i % 3)).fill([0xff8a5c, 0xffc861, 0x7fb2ff, 0xc9a2ff, 0x4fd18b][i % 5]));
  }
  // arxitektura: chizma stoli (blueprint)
  const b = ARCH_BOARD;
  const bp = new Graphics().rect(b.x + 3, b.y + 5, b.w, b.h).fill({ color: 0x000000, alpha: 0.4 })
    .roundRect(b.x, b.y, b.w, b.h, 4).fill(C.desk)
    .roundRect(b.x + 4, b.y + 4, b.w - 8, b.h - 8, 2).fill(0x1e3a5f);
  for (let x = b.x + 4; x <= b.x + b.w - 4; x += 10) bp.moveTo(x, b.y + 4).lineTo(x, b.y + b.h - 4);
  for (let y = b.y + 4; y <= b.y + b.h - 4; y += 10) bp.moveTo(b.x + 4, y).lineTo(b.x + b.w - 4, y);
  bp.stroke({ width: 0.5, color: 0x9fc4ee, alpha: 0.35 });
  const mods: Array<[number, number]> = [[12, 10], [58, 8], [100, 12], [34, 30], [82, 30]];
  for (const [mx, my] of mods) bp.rect(b.x + mx, b.y + my, 24, 10).stroke({ width: 1, color: 0xdbeafe });
  const link = (i: number, j: number) => bp.moveTo(b.x + mods[i][0] + 12, b.y + mods[i][1] + 5).lineTo(b.x + mods[j][0] + 12, b.y + mods[j][1] + 5);
  link(0, 1); link(1, 2); link(0, 3); link(1, 4); link(3, 4);
  bp.stroke({ width: 1, color: 0xdbeafe, alpha: 0.8 });
  container.addChild(bp);
  const l = LECTERN;
  container.addChild(new Graphics().rect(l.x + 3, l.y + 5, l.w, l.h).fill({ color: 0x000000, alpha: 0.4 }).roundRect(l.x, l.y, l.w, l.h, 4).fill(C.desk).rect(l.x + 8, l.y + 5, l.w - 16, l.h - 14).fill(0xe9e6df).rect(l.x + 8, l.y + 5, 3, l.h - 14).fill(C.orange));
  const lt = makeText('LOYIHA.md', 10, 0xff5a1f, { fontWeight: '700' });
  lt.anchor.set(0.5, 1); lt.position.set(l.x + l.w / 2, l.y - 4);
  container.addChild(lt);
  for (const p of PLANTS) container.addChild(plant(p));

  return {
    container,
    update(t) { for (const b of blinkers) b.g.alpha = Math.sin(t * b.rate + b.phase) > -0.2 ? 1 : 0.15; },
  };
}

/** Stol + yorqin monitor chizig'i (rol rangida). */
export function makeDesk(slot: DeskSlot, colorHex: string): Container {
  const { x, y, w, h } = slot.rect;
  const col = hexNum(colorHex);
  const c = new Container();
  c.addChild(
    new Graphics()
      .roundRect(x + 2, y + 4, w, h, 4).fill(C.deskShadow)
      .roundRect(x, y, w, h, 4).fill(C.desk).roundRect(x, y, w, 3, 2).fill({ color: 0xffffff, alpha: 0.12 })
      .roundRect(x + w / 2 - 17, y + 4, 34, 9, 2).fill(0x14110f)
      .roundRect(x + w / 2 - 14, y + 6, 28, 3.5, 1.5).fill(col)
      .roundRect(x + w / 2 - 14, y + 5, 28, 6, 3).fill({ color: col, alpha: 0.18 })
      .roundRect(x + w / 2 - 12, y + 17, 24, 5, 2).fill(0x2a2623)
      .circle(x + 10, y + 19, 3).fill(0xe9e6df),
  );
  c.zIndex = y + h - 1;
  return c;
}

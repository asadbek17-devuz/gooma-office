import { Application, Container } from 'pixi.js';
import { ROLES, type OfficeEvent, type RoomId } from '@gooma/shared';
import { Actor, type World } from './actor';
import { drawFloor, drawFurniture, makeDesk } from './furniture';
import {
  DeskAllocator, DESK_SLOTS, LIBRARY_SPOTS, ROOM_BY_ID, SCENE_H, SCENE_W, buildOfficeGrid,
} from './layout';
import { findPath, nearestWalkable, nearestFreePoint, walkableAt, cellCenter, cellOf, type Point } from './pathfinding';

export class OfficeScene implements World {
  private world = new Container();
  private actorsLayer = new Container();
  private furniture = drawFurniture();
  private grid = buildOfficeGrid();
  private desks = new DeskAllocator();
  private deskViews = new Map<string, Container>();
  private actors = new Map<string, Actor>();
  private reading = new Map<string, number>();
  private clickCbs = new Set<(id: string) => void>();
  private hoverCbs = new Set<(id: string | null, x: number, y: number) => void>();
  private time = 0;
  private tick = (t: { deltaMS: number }) => this.update(Math.min(0.1, t.deltaMS / 1000));

  constructor(private app: Application) {
    this.actorsLayer.sortableChildren = true;
    this.world.addChild(drawFloor(), this.furniture.container, this.actorsLayer);
    app.stage.addChild(this.world);
    app.ticker.add(this.tick);
  }

  // ───────── World (Actor uchun) ─────────
  path(from: Point, to: Point): Point[] | null { return findPath(this.grid, from, to); }
  readingSpot(id: string): Point {
    let i = this.reading.get(id);
    if (i === undefined) {
      const used = new Set(this.reading.values());
      i = LIBRARY_SPOTS.findIndex((_, k) => !used.has(k));
      if (i < 0) i = this.reading.size % LIBRARY_SPOTS.length;
      this.reading.set(id, i);
    }
    return LIBRARY_SPOTS[i];
  }
  releaseReading(id: string): void { this.reading.delete(id); }
  roomVisit(room: RoomId, id: string): Point {
    const d = ROOM_BY_ID[room].doors[0].inside;
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const p = { x: d.x + ((h % 7) - 3) * 9, y: d.y - 14 - ((h >> 3) % 4) * 12 };
    const c = nearestWalkable(this.grid, ...cellOf(this.grid, p));
    return c ? cellCenter(this.grid, c[0], c[1]) : d;
  }
  freeSpot(p: Point, id: string): Point {
    const others: Point[] = [];
    for (const [k, a] of this.actors) if (k !== id && !a.robot.moving) others.push({ x: a.robot.x, y: a.robot.y });
    return nearestFreePoint(this.grid, p, others);
  }
  positionOf(id: string): Point | undefined { const a = this.actors.get(id); return a && { x: a.robot.x, y: a.robot.y }; }

  // ───────── Hodisalar ─────────
  onHover(cb: (id: string | null, x: number, y: number) => void): () => void { this.hoverCbs.add(cb); return () => this.hoverCbs.delete(cb); }
  onClick(cb: (id: string) => void): () => void { this.clickCbs.add(cb); return () => this.clickCbs.delete(cb); }

  dispatch(e: OfficeEvent): void {
    switch (e.type) {
      case 'agent.spawned': return this.spawn(e);
      case 'agent.status': return this.actors.get(e.agentId)?.setStatus(e.status, e.bubble);
      case 'memory.read': return this.actors.get(e.agentId)?.memoryRead(e.pct);
      case 'agent.removed': return this.remove(e.agentId);
      case 'agent.move': return this.move(e);
      default: return; // boshqa hodisalar sahnaga tegishli emas
    }
  }

  private spawn(e: Extract<OfficeEvent, { type: 'agent.spawned' }>): void {
    const { agent } = e;
    if (!ROLES[agent.role]) return;
    const existing = this.actors.get(agent.id);
    if (existing) { existing.setStatus(agent.status, agent.bubble); return; }
    const room = ROLES[agent.role].room;
    const desk = this.desks.alloc(room, agent.id);
    if (desk) {
      const dv = makeDesk(desk, ROLES[agent.role].color);
      this.deskViews.set(agent.id, dv);
      this.actorsLayer.addChild(dv);
    }
    const actor = new Actor({ ...agent }, { ...ROOM_BY_ID[room].doors[0].entrance }, desk, this);
    actor.robot.view.on('pointertap', () => this.clickCbs.forEach((cb) => cb(agent.id)));
    actor.robot.view.on('pointerover', (e) => this.hoverCbs.forEach((cb) => cb(agent.id, e.global.x, e.global.y)));
    actor.robot.view.on('pointerout', () => this.hoverCbs.forEach((cb) => cb(null, 0, 0)));
    this.actors.set(agent.id, actor);
    this.actorsLayer.addChild(actor.robot.view);
  }

  private move(e: Extract<OfficeEvent, { type: 'agent.move' }>): void {
    const a = this.actors.get(e.agentId);
    if (!a) return;
    if (typeof e.to === 'string') { if (ROOM_BY_ID[e.to]) a.visitPoint(this.roomVisit(e.to, e.agentId)); return; }
    const t = this.positionOf(e.to.agentId);
    if (!t) return;
    const side = a.robot.x > t.x ? 1 : -1;
    a.visitPoint({ x: t.x + side * 30, y: t.y });
  }

  private remove(id: string): void {
    const a = this.actors.get(id);
    if (!a) return;
    this.actors.delete(id);
    const door = ROOM_BY_ID[ROLES[a.info.role].room].doors[0].entrance;
    a.leave(door, () => {
      a.robot.view.destroy({ children: true });
      this.deskViews.get(id)?.destroy({ children: true });
      this.deskViews.delete(id);
      this.desks.free(id);
    });
  }

  // ───────── Hajm va yangilash ─────────
  setSize(w: number, h: number): void {
    this.app.renderer.resize(w, h);
    const s = Math.min(w / SCENE_W, h / SCENE_H);
    this.world.scale.set(s);
    this.world.position.set((w - SCENE_W * s) / 2, (h - SCENE_H * s) / 2);
  }

  private update(dt: number): void {
    this.time += dt;
    this.furniture.update(this.time);
    for (const a of this.actors.values()) a.update(dt);
    this.separate(dt);
  }

  /** Robotlar ustma-ust tushmasin: yurayotganlarni yo'lga perpendikulyar itaradi, yorliqlarni vertikal siljitadi. */
  private separate(dt: number): void {
    const list = [...this.actors.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([, a]) => a.robot);
    const level = new Map<string, number>();
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d < 30) level.set(b.id, Math.max(level.get(b.id) ?? 0, (level.get(a.id) ?? 0) + 1));
        if (d >= 28) continue;
        const push = (r: typeof a, sx: number, sy: number) => {
          if (!r.walking) return;
          const h = r.heading;
          let px = sx, py = sy;
          if (h) { px = -h.y; py = h.x; if (px * sx + py * sy < 0) { px = -px; py = -py; } }
          const k = (28 - d) * 3 * dt + 6 * dt;
          const nx = r.x + px * k, ny = r.y + py * k;
          if (walkableAt(this.grid, { x: nx, y: ny })) r.nudge(px * k, py * k);
        };
        const ux = d > 0.01 ? dx / d : 1, uy = d > 0.01 ? dy / d : 0;
        push(a, -ux, -uy);
        push(b, ux, uy);
      }
    }
    for (const r of list) r.setTagLevel(level.get(r.id) ?? 0);
  }

  destroy(): void { this.app.ticker.remove(this.tick); this.clickCbs.clear(); this.hoverCbs.clear(); }
}

export { DESK_SLOTS };

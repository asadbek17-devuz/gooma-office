import { Application, Container } from 'pixi.js';
import { ROLES, type OfficeEvent, type RoomId } from '@gooma/shared';
import { Actor, type World } from './actor';
import { drawFloor, drawFurniture, makeDesk } from './furniture';
import {
  DeskAllocator, DESK_SLOTS, LIBRARY_SPOTS, ROOM_BY_ID, SCENE_H, SCENE_W, buildOfficeGrid,
} from './layout';
import { findPath, nearestWalkable, cellCenter, cellOf, type Point } from './pathfinding';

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
  positionOf(id: string): Point | undefined { const a = this.actors.get(id); return a && { x: a.robot.x, y: a.robot.y }; }

  // ───────── Hodisalar ─────────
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
  }

  destroy(): void { this.app.ticker.remove(this.tick); this.clickCbs.clear(); }
}

export { DESK_SLOTS };

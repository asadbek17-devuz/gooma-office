import { ROLES, type AgentInfo, type RoomId } from '@gooma/shared';
import type { DeskSlot } from './layout';
import type { Point } from './pathfinding';
import { Robot } from './robot';

export interface World {
  path(from: Point, to: Point): Point[] | null;
  readingSpot(agentId: string): Point;
  releaseReading(agentId: string): void;
  roomVisit(room: RoomId, agentId: string): Point;
  positionOf(agentId: string): Point | undefined;
  freeSpot(p: Point, agentId: string): Point;
}

const LINGER = 10; // soniya: boshqa xonada/yonida turib, keyin stolga qaytadi

/** Agent xatti-harakati: qayerda bo'lishi kerak (kutubxona / tashrif / stol) va u yerga yurish. */
export class Actor {
  readonly robot: Robot;
  desk?: DeskSlot;
  home: Point;
  memReading = false;
  private visit?: Point;
  private linger = 0;
  private goal?: Point;
  private arrived = true;

  constructor(public info: AgentInfo, spawn: Point, desk: DeskSlot | undefined, private readonly world: World) {
    this.robot = new Robot(info.id, info.name, ROLES[info.role].color);
    this.desk = desk;
    this.home = desk?.seat ?? world.roomVisit(ROLES[info.role].room, info.id);
    this.robot.setPosition(spawn);
    this.robot.setStatus(info.status);
    if (info.bubble) this.robot.say(info.bubble);
    this.robot.fadeIn();
    this.retarget(true);
  }

  private get reading(): boolean { return this.robot.status === 'reading' || this.memReading; }

  private desired(): Point {
    if (this.reading) return this.world.readingSpot(this.info.id);
    this.world.releaseReading(this.info.id);
    return this.visit ? this.world.freeSpot(this.visit, this.info.id) : this.home;
  }

  setStatus(status: AgentInfo['status'], bubble?: string): void {
    this.robot.setStatus(status);
    this.info.status = status;
    if (status !== 'reading') this.memReading = false;
    if (bubble !== undefined) this.robot.say(bubble, status === 'error');
    this.retarget();
  }

  memoryRead(pct: number): void {
    this.memReading = pct < 100;
    this.robot.say(`LOYIHA.md o‘qimoqda · ${Math.round(pct)}%`, this.memReading);
    this.retarget();
  }

  visitPoint(p: Point): void { this.visit = p; this.linger = 0; this.retarget(); }
  clearVisit(): void { this.visit = undefined; this.linger = 0; this.retarget(); }

  retarget(force = false): void {
    const to = this.desired();
    if (!force && this.goal && Math.hypot(this.goal.x - to.x, this.goal.y - to.y) < 2) return;
    this.goal = to;
    this.arrived = false;
    const path = this.world.path({ x: this.robot.x, y: this.robot.y }, to);
    if (!path) { this.robot.setPosition(to); this.arrived = true; return; }
    this.robot.followPath(path, () => { this.arrived = true; if (this.visit && !this.reading) this.linger = LINGER; });
  }

  leave(door: Point, done: () => void): void {
    this.world.releaseReading(this.info.id);
    this.robot.say(undefined);
    const path = this.world.path({ x: this.robot.x, y: this.robot.y }, door) ?? [];
    this.goal = door;
    this.robot.followPath(path, () => this.robot.fadeOut(done));
  }

  update(dt: number): void {
    this.robot.update(dt);
    if (this.linger > 0 && this.arrived && (this.linger -= dt) <= 0) this.clearVisit();
  }
}

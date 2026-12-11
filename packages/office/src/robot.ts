import { Container, Graphics, Rectangle } from 'pixi.js';
import type { AgentStatus } from '@gooma/shared';
import { Bubble, hexNum, makeText } from './bubble';
import type { Point } from './pathfinding';

export const WALK_SPEED = 90; // px/s
const ACCEL = 260;
const SCALE = 0.75;

const STATUS_DOT: Record<AgentStatus, number> = {
  idle: 0x8a8580, thinking: 0xffc861, working: 0x4fd18b, testing: 0x7fb2ff, reviewing: 0xc9a2ff,
  reading: 0x5ee0d0, walking: 0x8a8580, waiting: 0xff8a5c, done: 0x4fd18b, error: 0xff3b30,
};

export class Robot {
  readonly view = new Container();
  readonly bubble = new Bubble();
  status: AgentStatus = 'idle';
  private color: number;
  private upper = new Container();
  private wheel = new Graphics();
  private eyes = new Graphics();
  private ball = new Graphics();
  private dot = new Graphics();
  private t = Math.random() * 10;
  private nextBlink = 2 + Math.random() * 4;
  private blinkT = 0;
  private path: Point[] = [];
  private speed = 0;
  private onArrive?: () => void;
  private fade = 1; // maqsad alpha
  private fadeCb?: () => void;
  private tag = new Container();
  private delay = 0;
  private tagTarget = 0;

  constructor(readonly id: string, name: string, colorHex: string) {
    this.color = hexNum(colorHex);
    const gfx = new Container();
    gfx.scale.set(SCALE);
    this.wheel.position.set(0, -6);
    this.drawWheel();
    // gavda + bosh + antenna
    const body = new Graphics()
      .roundRect(-11, -27, 22, 18, 6).fill(this.color)
      .roundRect(-11, -27, 22, 5, 3).fill({ color: 0xffffff, alpha: 0.18 });
    const head = new Graphics()
      .rect(-1, -52, 2, 9).fill(0x6b6560)
      .roundRect(-14, -46, 28, 21, 8).fill(0xededef)
      .roundRect(-11, -43, 22, 14, 5).fill(0x1b1917);
    this.ball.circle(0, -53, 3.4).fill(this.color);
    this.upper.addChild(body, head, this.eyes, this.ball);
    gfx.addChild(this.wheel, this.upper);

    const tagText = makeText(name, 10, colorHex, { fontWeight: '600' });
    const pw = tagText.width + 20, ph = 14;
    const pill = new Graphics().roundRect(-pw / 2, 0, pw, ph, 7).fill({ color: 0x0f0e0d, alpha: 0.9 }).stroke({ width: 1, color: 0x3a332d });
    tagText.position.set(-pw / 2 + 14, 1.5);
    this.dot.position.set(-pw / 2 + 7, ph / 2);
    const tag = this.tag;
    tag.position.set(0, 4);
    tag.addChild(pill, tagText, this.dot);

    this.bubble.position.set(0, -54);
    this.view.addChild(gfx, tag, this.bubble);
    this.view.eventMode = 'static';
    this.view.cursor = 'pointer';
    this.view.hitArea = new Rectangle(-18, -52, 36, 74);
    this.drawEyes('open');
    this.setStatus('idle');
  }

  get x(): number { return this.view.x; }
  get y(): number { return this.view.y; }
  get moving(): boolean { return this.path.length > 0; }
  setPosition(p: Point): void { this.view.position.set(p.x, p.y); this.view.zIndex = p.y; }

  setStatus(s: AgentStatus): void {
    this.status = s;
    if (s !== 'error') this.drawEyes('open');
    this.dot.clear().circle(0, 0, 3).fill(STATUS_DOT[s]);
  }
  say(text: string | undefined, sticky = false): void { text ? this.bubble.show(friendly(text), sticky) : this.bubble.hide(); }
  /** Yurish yo'nalishi (birlik vektor) yoki null. */
  get heading(): Point | null {
    const n = this.path[0];
    if (!n) return null;
    const d = Math.hypot(n.x - this.x, n.y - this.y);
    return d > 0.01 ? { x: (n.x - this.x) / d, y: (n.y - this.y) / d } : null;
  }
  get walking(): boolean { return this.path.length > 0 && this.delay <= 0; }
  nudge(dx: number, dy: number): void { this.view.position.set(this.x + dx, this.y + dy); this.view.zIndex = this.y; }
  setTagLevel(n: number): void { this.tagTarget = n * 15; }

  followPath(path: Point[], onArrive?: () => void): void {
    this.path = path.slice();
    this.delay = path.length ? hash01(this.id) * 0.6 : 0;
    this.onArrive = onArrive;
    if (!path.length) { this.speed = 0; const cb = onArrive; this.onArrive = undefined; cb?.(); }
  }
  stop(): void { this.path = []; this.speed = 0; this.onArrive = undefined; }

  fadeIn(): void { this.fade = 1; this.view.alpha = 0; }
  fadeOut(cb: () => void): void { this.fade = 0; this.fadeCb = cb; }

  private drawWheel(): void {
    this.wheel.clear().circle(0, 0, 6).fill(0x2a2623).stroke({ width: 1, color: 0x4a423b })
      .moveTo(-5, 0).lineTo(5, 0).moveTo(0, -5).lineTo(0, 5).stroke({ width: 1.2, color: 0x6b6560 });
  }
  private drawEyes(mode: 'open' | 'blink' | 'red'): void {
    const c = mode === 'red' ? 0xff3b30 : this.color;
    this.eyes.clear();
    if (mode === 'blink') this.eyes.rect(-7, -36, 5, 1.6).rect(2, -36, 5, 1.6).fill(c);
    else this.eyes.circle(-4.5, -36, 2.6).circle(4.5, -36, 2.6).fill(c);
  }

  update(dt: number): void {
    this.t += dt;
    this.bubble.update(dt);
    // fade
    const a = this.view.alpha;
    if (a !== this.fade) {
      this.view.alpha = a < this.fade ? Math.min(this.fade, a + dt * 3) : Math.max(this.fade, a - dt * 3);
      if (this.view.alpha === 0 && this.fadeCb) { const cb = this.fadeCb; this.fadeCb = undefined; cb(); return; }
    }
    // harakat (tezlanish/sekinlashish bilan)
    let bob = 0;
    let tilt = 0;
    if (this.path.length && this.delay > 0) this.delay -= dt;
    if (this.path.length && this.delay <= 0) {
      let remaining = 0;
      let px = this.x, py = this.y;
      for (const p of this.path) { remaining += Math.hypot(p.x - px, p.y - py); px = p.x; py = p.y; }
      const target = Math.min(WALK_SPEED, Math.sqrt(2 * ACCEL * remaining) + 12);
      this.speed += Math.max(-ACCEL * dt * 1.5, Math.min(ACCEL * dt, target - this.speed));
      let step = this.speed * dt;
      while (step > 0 && this.path.length) {
        const n = this.path[0];
        const dx = n.x - this.x, dy = n.y - this.y;
        const d = Math.hypot(dx, dy);
        if (d <= step) { this.setPosition(n); this.path.shift(); step -= d; }
        else { this.setPosition({ x: this.x + (dx / d) * step, y: this.y + (dy / d) * step }); step = 0; tilt = Math.sign(dx) * Math.min(1, this.speed / WALK_SPEED) * 0.06; }
      }
      this.wheel.rotation += (this.speed * dt) / 6;
      bob = Math.sin(this.t * 18) * 0.4;
      if (!this.path.length) { this.speed = 0; const cb = this.onArrive; this.onArrive = undefined; cb?.(); }
    } else {
      switch (this.status) {
        case 'working': case 'testing': case 'reviewing': bob = Math.sin(this.t * 14) * 0.9; break;
        case 'thinking': bob = Math.sin(this.t * 3) * 1.2; this.ball.alpha = 0.6 + 0.4 * Math.sin(this.t * 6); break;
        case 'done': bob = Math.abs(Math.sin(this.t * 2)) * -1.5; break;
        default: bob = Math.sin(this.t * 1.8) * 1.0;
      }
    }
    if (this.status !== 'thinking') this.ball.alpha = 1;
    this.tag.y += (4 + this.tagTarget - this.tag.y) * Math.min(1, dt * 10);
    this.upper.y = bob;
    this.upper.rotation = tilt;
    // ko'z: pirpirash / xato
    if (this.status === 'error') this.drawEyes(Math.floor(this.t * 4) % 2 ? 'red' : 'open');
    else if (this.blinkT > 0) { this.blinkT -= dt; if (this.blinkT <= 0) this.drawEyes('open'); }
    else if ((this.nextBlink -= dt) <= 0) { this.nextBlink = 2 + Math.random() * 4; this.blinkT = 0.13; this.drawEyes('blink'); }
  }
}

function hash01(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 100) / 100;
}

const QUOTE = /["'`]/g;
/** Uzun asbob/buyruq matnlarini do'stona qisqa gapga aylantiradi (to'liq matn Faollik lentasida). */
export function friendly(text: string, max = 28): string {
  const t = text.trim();
  const m = /^(Buyruq|Bash|Command)\s*:\s*(.*)$/i.exec(t);
  let out = t;
  if (m) {
    const c = m[2];
    if (/\b(test|vitest|jest|pytest|playwright)\b/i.test(c)) out = 'Test ishga tushirdi';
    else if (/\b(grep|rg|find|ls|fd|locate)\b/.test(c)) out = 'Qidiryapti';
    else if (/\b(cat|head|tail|sed|less)\b/.test(c)) out = 'Fayl o‘qiyapti';
    else if (/\b(build|tsc|vite|webpack)\b/.test(c)) out = 'Build qilyapti';
    else if (/\b(install|add)\b/.test(c)) out = 'Paket o‘rnatyapti';
    else if (/\bgit\b/.test(c)) out = 'Git bilan ishlayapti';
    else out = 'Buyruq bajaryapti';
  } else {
    const f = /^(Read|O‘qimoqda|Fayl o‘qiyapti|Edit|Write|Yozmoqda|Fayl yozyapti)\s*:?\s*(.*)$/i.exec(t);
    if (f && f[2]) {
      const base = f[2].replace(QUOTE, '').split('/').pop() ?? '';
      out = (/^(read|o‘qimoqda|fayl o‘qiyapti)/i.test(f[1]) ? 'Fayl o‘qiyapti: ' : 'Fayl yozyapti: ') + base;
    }
  }
  return out.length > max ? out.slice(0, max - 1) + '…' : out;
}

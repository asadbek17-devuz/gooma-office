// Sof (pure) A* — Pixi'ga bog'liq emas.
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Grid { cols: number; rows: number; cell: number; blocked: Uint8Array }

export function inRect(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
}

/** Katak blokerga tegsa (kesishsa) va markazi ochiq joyda (eshik) bo'lmasa — to'silgan. */
export function buildGrid(width: number, height: number, cell: number, blockers: Rect[], openings: Rect[] = []): Grid {
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const blocked = new Uint8Array(cols * rows);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const px = cx * cell + cell / 2;
      const py = cy * cell + cell / 2;
      const x0 = cx * cell, y0 = cy * cell;
      if (blockers.some((b) => b.x < x0 + cell && b.x + b.w > x0 && b.y < y0 + cell && b.y + b.h > y0) && !openings.some((o) => inRect(o, px, py))) blocked[cy * cols + cx] = 1;
    }
  }
  return { cols, rows, cell, blocked };
}

export function cellOf(g: Grid, p: Point): [number, number] {
  return [Math.min(g.cols - 1, Math.max(0, Math.floor(p.x / g.cell))), Math.min(g.rows - 1, Math.max(0, Math.floor(p.y / g.cell)))];
}
export function cellCenter(g: Grid, cx: number, cy: number): Point {
  return { x: cx * g.cell + g.cell / 2, y: cy * g.cell + g.cell / 2 };
}
export function walkableCell(g: Grid, cx: number, cy: number): boolean {
  return cx >= 0 && cy >= 0 && cx < g.cols && cy < g.rows && g.blocked[cy * g.cols + cx] === 0;
}
export function walkableAt(g: Grid, p: Point): boolean {
  const [cx, cy] = cellOf(g, p);
  return walkableCell(g, cx, cy);
}

/** Eng yaqin yurish mumkin bo'lgan katak (halqa bo'ylab qidiradi). */
export function nearestWalkable(g: Grid, cx: number, cy: number): [number, number] | null {
  if (walkableCell(g, cx, cy)) return [cx, cy];
  const maxR = Math.max(g.cols, g.rows);
  for (let r = 1; r < maxR; r++) {
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (!walkableCell(g, cx + dx, cy + dy)) continue;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = [cx + dx, cy + dy]; }
      }
    }
    if (best) return best;
  }
  return null;
}

class MinHeap {
  private items: number[] = [];
  constructor(private readonly f: Float32Array) {}
  get size() { return this.items.length; }
  push(n: number) {
    const a = this.items; a.push(n);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.f[a[p]] <= this.f[a[i]]) break;
      [a[p], a[i]] = [a[i], a[p]]; i = p;
    }
  }
  pop(): number {
    const a = this.items; const top = a[0]; const last = a.pop()!;
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && this.f[a[l]] < this.f[a[m]]) m = l;
        if (r < a.length && this.f[a[r]] < this.f[a[m]]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

function lineClear(g: Grid, a: Point, b: Point): boolean {
  const dist = Math.hypot(b.x - a.x, b.y - a.y);
  const steps = Math.ceil(dist / (g.cell / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!walkableAt(g, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) return false;
  }
  return true;
}

/**
 * from -> to yo'li (waypointlar, boshlanish nuqtasisiz). Maqsad to'silgan bo'lsa eng yaqin
 * yurish mumkin katakka suriladi. Yo'l topilmasa null; allaqachon yetib kelgan bo'lsa [].
 */
export function findPath(g: Grid, from: Point, to: Point, smooth = true): Point[] | null {
  const s = nearestWalkable(g, ...cellOf(g, from));
  const e = nearestWalkable(g, ...cellOf(g, to));
  if (!s || !e) return null;
  const goalPt = walkableAt(g, to) ? to : cellCenter(g, e[0], e[1]);
  const N = g.cols * g.rows;
  const start = s[1] * g.cols + s[0];
  const goal = e[1] * g.cols + e[0];
  if (start === goal) return Math.hypot(goalPt.x - from.x, goalPt.y - from.y) < 1 ? [] : [goalPt];

  const gs = new Float32Array(N).fill(Infinity);
  const fs = new Float32Array(N);
  const prev = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const heap = new MinHeap(fs);
  const h = (i: number) => {
    const dx = Math.abs((i % g.cols) - e[0]); const dy = Math.abs(Math.floor(i / g.cols) - e[1]);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  gs[start] = 0; fs[start] = h(start); heap.push(start);
  let found = false;
  while (heap.size) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    if (cur === goal) { found = true; break; }
    const cx = cur % g.cols, cy = (cur - cx) / g.cols;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (!walkableCell(g, nx, ny)) continue;
        if (dx && dy && (!walkableCell(g, cx + dx, cy) || !walkableCell(g, cx, cy + dy))) continue; // burchakdan kesmaslik
        const ni = ny * g.cols + nx;
        if (closed[ni]) continue;
        const ng = gs[cur] + (dx && dy ? Math.SQRT2 : 1);
        if (ng < gs[ni]) { gs[ni] = ng; prev[ni] = cur; fs[ni] = ng + h(ni); heap.push(ni); }
      }
    }
  }
  if (!found) return null;
  const cells: Point[] = [];
  for (let i = goal; i !== -1 && i !== start; i = prev[i]) cells.push(cellCenter(g, i % g.cols, Math.floor(i / g.cols)));
  cells.reverse();
  cells[cells.length - 1] = goalPt;
  if (!smooth) return cells;
  const out: Point[] = [];
  let anchor = from;
  let idx = 0;
  while (idx < cells.length) {
    let far = idx;
    for (let j = cells.length - 1; j > idx; j--) if (lineClear(g, anchor, cells[j])) { far = j; break; }
    out.push(cells[far]); anchor = cells[far]; idx = far + 1;
  }
  return out;
}

/** Band bo'lmagan eng yaqin yurish mumkin nuqta (halqa bo'ylab); hamma band bo'lsa — eng yaqin yurish mumkin katak. */
export function nearestFreePoint(g: Grid, target: Point, occupied: Point[], minDist = 28): Point {
  const free = (p: Point) => walkableAt(g, p) && occupied.every((o) => Math.hypot(o.x - p.x, o.y - p.y) >= minDist);
  if (free(target)) return target;
  const step = g.cell;
  for (let r = 1; r <= 8; r++) {
    let best: Point | null = null;
    let bd = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const p = { x: target.x + dx * step, y: target.y + dy * step };
        if (!free(p)) continue;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = p; }
      }
    }
    if (best) return best;
  }
  const c = nearestWalkable(g, ...cellOf(g, target));
  return c ? cellCenter(g, c[0], c[1]) : target;
}

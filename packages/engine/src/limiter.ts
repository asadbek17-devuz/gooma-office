import type { Runner } from './claude-runner.js';

/** Barcha loyihalar bo'yicha bir vaqtdagi claude jarayonlari soni chegarasi; loyihalar orasida round-robin. */
export class Limiter {
  active = 0; peak = 0;
  private queues = new Map<string, (() => void)[]>();
  private order: string[] = [];
  private cursor = 0;
  constructor(public max: number) {}

  private acquire(project: string): Promise<void> {
    if (this.active < this.max && this.order.length === 0) { this.take(); return Promise.resolve(); }
    return new Promise((resolve) => {
      let q = this.queues.get(project);
      if (!q) { q = []; this.queues.set(project, q); this.order.push(project); }
      q.push(() => { this.take(); resolve(); });
    });
  }
  private take(): void { this.active++; if (this.active > this.peak) this.peak = this.active; }
  private release(): void {
    this.active--;
    while (this.active < this.max && this.order.length) {
      if (this.cursor >= this.order.length) this.cursor = 0;
      const p = this.order[this.cursor];
      const q = this.queues.get(p)!;
      q.shift()!();
      if (!q.length) { this.queues.delete(p); this.order.splice(this.cursor, 1); } else this.cursor++;
    }
  }

  wrap(inner: Runner, project: string): Runner {
    const lim = this;
    return {
      async *run(spec, signal) {
        await lim.acquire(project);
        try { yield* inner.run(spec, signal); } finally { lim.release(); }
      },
    };
  }
}

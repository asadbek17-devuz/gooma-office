// CSP unsafe-eval ni taqiqlaydi (Electron xavfsizligi) — PixiJS uchun eval'siz shader yo'li.
import 'pixi.js/unsafe-eval';
import { Application } from 'pixi.js';
import type { OfficeEvent } from '@gooma/shared';
import { OfficeScene } from './scene';

export interface OfficeOptions { width?: number; height?: number }
export interface OfficeHandle {
  dispatch(e: OfficeEvent): void;
  setSize(w: number, h: number): void;
  onAgentClick(cb: (agentId: string) => void): () => void;
  /** Robot ustiga sichqoncha: (agentId, x, y) — chiqqanda agentId = null. Koordinatalar canvas ichida (CSS px). */
  onAgentHover(cb: (agentId: string | null, x: number, y: number) => void): () => void;
  destroy(): void;
}

export async function createOffice(container: HTMLElement, opts: OfficeOptions = {}): Promise<OfficeHandle> {
  const fixed = opts.width !== undefined && opts.height !== undefined;
  const w0 = opts.width ?? (container.clientWidth || 1060);
  const h0 = opts.height ?? (container.clientHeight || 620);
  const app = new Application();
  await app.init({ width: w0, height: h0, background: 0x0b0a09, antialias: true, resolution: window.devicePixelRatio || 1, autoDensity: true });
  container.appendChild(app.canvas);
  const scene = new OfficeScene(app);
  scene.setSize(w0, h0);
  let ro: ResizeObserver | undefined;
  if (!fixed && typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => { if (container.clientWidth && container.clientHeight) scene.setSize(container.clientWidth, container.clientHeight); });
    ro.observe(container);
  }
  let dead = false;
  return {
    dispatch: (e) => { if (!dead) scene.dispatch(e); },
    setSize: (w, h) => { if (!dead) scene.setSize(w, h); },
    onAgentClick: (cb) => scene.onClick(cb),
    onAgentHover: (cb) => scene.onHover(cb),
    destroy() {
      if (dead) return;
      dead = true;
      ro?.disconnect();
      scene.destroy();
      app.destroy({ removeView: true }, { children: true });
    },
  };
}

export { startDemoSimulator } from './demo-sim';

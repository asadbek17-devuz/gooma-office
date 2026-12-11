import { Container, Graphics, Text } from 'pixi.js';

export const FONT = 'Nunito, system-ui, -apple-system, "Segoe UI", sans-serif';
export const hexNum = (hex: string): number => Number.parseInt(hex.replace('#', ''), 16);

export function makeText(text: string, size: number, fill: string | number, extra: Record<string, unknown> = {}): Text {
  return new Text({ text, resolution: 2, style: { fontFamily: FONT, fontSize: size, fill, ...extra } });
}

const FADE_AFTER = 8; // soniya
const FADE_TIME = 0.6;

/** Oq pufakcha: matn o'zgarganda qayta chiziladi, ~8s dan so'ng so'nadi (sticky bo'lmasa). */
export class Bubble extends Container {
  private bg = new Graphics();
  private txt: Text;
  private age = 0;
  private sticky = false;
  private shown = false;

  constructor() {
    super();
    this.txt = makeText('', 11, 0x000000, { wordWrap: true, wordWrapWidth: 154, lineHeight: 14, breakWords: true });
    this.addChild(this.bg, this.txt);
    this.visible = false;
    this.eventMode = 'none';
  }

  get text(): string { return this.shown ? this.txt.text : ''; }

  show(text: string, sticky = false): void {
    if (!text) return this.hide();
    if (this.txt.text !== text) {
      this.txt.text = text;
      const w = Math.min(170, this.txt.width + 16);
      const h = this.txt.height + 12;
      this.txt.position.set(8, 6);
      this.bg.clear()
        .roundRect(0, 0, w, h, 8).fill({ color: 0xffffff, alpha: 0.97 })
        .poly([w / 2 - 5, h - 0.5, w / 2 + 5, h - 0.5, w / 2, h + 6]).fill(0xffffff);
      this.pivot.set(w / 2, h + 6); // pastki-o'rta = robot tepasi
    }
    this.sticky = sticky;
    this.age = 0;
    this.shown = true;
    this.visible = true;
    this.alpha = 1;
  }

  hide(): void { this.shown = false; this.visible = false; }

  update(dt: number): void {
    if (!this.shown || this.sticky) return;
    this.age += dt;
    if (this.age > FADE_AFTER) {
      this.alpha = Math.max(0, 1 - (this.age - FADE_AFTER) / FADE_TIME);
      if (this.alpha <= 0) this.hide();
    }
  }
}

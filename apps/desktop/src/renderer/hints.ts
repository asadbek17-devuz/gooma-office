// Vimium/Tridactyl uslubidagi klaviatura boshqaruvi: toza funksiyalar + DOM yordamchilari.

export const HINT_CHARS = 'asdfghjkl';
export const KB_KEY = 'gooma.keyboard.enabled';
export const KB_EVENT = 'gooma:kb-setting';

export function kbEnabled(): boolean { try { return localStorage.getItem(KB_KEY) !== '0'; } catch { return true; } }
export function setKbEnabled(v: boolean) {
  try { localStorage.setItem(KB_KEY, v ? '1' : '0'); } catch { /* ignore */ }
  try { window.dispatchEvent(new Event(KB_EVENT)); } catch { /* ignore */ }
}

/** n ta element uchun bir xil uzunlikdagi (prefikssiz) yorliqlar: AA, AS, AD ... (kamida 2 harf). */
export function generateLabels(n: number, chars = HINT_CHARS): string[] {
  if (n <= 0) return [];
  const base = chars.length;
  let len = 2;
  while (base ** len < n) len++;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    let s = ''; let v = i;
    for (let k = 0; k < len; k++) { s = chars[v % base] + s; v = Math.floor(v / base); }
    out.push(s);
  }
  return out;
}

export interface RectLike { left: number; top: number; width: number; height: number }

export function rectInViewport(r: RectLike, vw: number, vh: number): boolean {
  if (r.width < 2 || r.height < 2) return false;
  return r.left + r.width > 0 && r.top + r.height > 0 && r.left < vw && r.top < vh;
}

/** Ko'rinadigan qismning markazi (viewport ichida) — elementFromPoint uchun. */
export function visibleCenter(r: RectLike, vw: number, vh: number): { x: number; y: number } {
  const l = Math.max(0, r.left), t = Math.max(0, r.top);
  const rr = Math.min(vw - 1, r.left + r.width), b = Math.min(vh - 1, r.top + r.height);
  return { x: (l + rr) / 2, y: (t + b) / 2 };
}

export interface HintMatch { matches: number[]; unique: number | null }
/** Yozilgan prefiksga mos yorliqlar indekslari; bitta qolsa va u to'liq mos bo'lsa unique. */
export function matchLabels(labels: string[], typed: string): HintMatch {
  const t = typed.toLowerCase();
  const matches: number[] = [];
  labels.forEach((l, i) => { if (l.toLowerCase().startsWith(t)) matches.push(i); });
  const exact = matches.length === 1 && labels[matches[0]].length === t.length ? matches[0] : null;
  return { matches, unique: exact };
}

export const INTERACTIVE = [
  'button', 'a[href]', '[role=button]', '[role=tab]', '[role=menuitem]', 'input:not([type=hidden])', 'select', 'textarea',
  '[tabindex]:not([tabindex="-1"])', 'summary', 'label', '[data-hint]',
].join(',');

export const TYPING_SEL = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], .xterm, .nvim-panel, .nvim-term';

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && typeof el.closest === 'function' && !!el.closest(TYPING_SEL);
}

function isDisabled(el: HTMLElement): boolean {
  return (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true' || !!el.closest('fieldset:disabled');
}

function hasControl(el: HTMLElement): boolean {
  if (el.tagName !== 'LABEL') return true;
  const l = el as HTMLLabelElement;
  return !!(l.control || l.querySelector('input, select, textarea, button'));
}

export interface Candidate { el: HTMLElement; rect: DOMRect }

/** Ochiq modal bo'lsa — eng ustkisi; aks holda butun hujjat. */
export function activeRoot(doc: Document = document): ParentNode {
  const ms = Array.from(doc.querySelectorAll<HTMLElement>('.modal, [role=dialog], .drawerscrim'));
  const vis = ms.filter((m) => m.getClientRects().length > 0);
  return vis.length ? vis[vis.length - 1] : doc;
}

export function collectCandidates(doc: Document = document): Candidate[] {
  const win = doc.defaultView ?? window;
  const vw = win.innerWidth, vh = win.innerHeight;
  const root = activeRoot(doc);
  const out: Candidate[] = [];
  const seen = new Set<HTMLElement>();
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(INTERACTIVE))) {
    if (seen.has(el) || el.closest('.hints-overlay, .hints-help, canvas, .xterm') || el.tagName === 'CANVAS') continue;
    if (isDisabled(el) || !hasControl(el)) continue;
    if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'hidden') continue;
    const cs = win.getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') continue;
    const rect = el.getBoundingClientRect();
    if (!rectInViewport(rect, vw, vh)) continue;
    const { x, y } = visibleCenter(rect, vw, vh);
    const top = doc.elementFromPoint(x, y);
    if (!top || !(top === el || el.contains(top) || top.contains(el) || (top as HTMLElement).closest('label') === el)) continue;
    // label ichidagi input allaqachon alohida hint oladi
    if (el.tagName === 'LABEL' && el.querySelector('input, select, textarea, button')) { /* label ham qoladi, lekin input ustun */ }
    seen.add(el); out.push({ el, rect });
  }
  // ichma-ich bir xil joydagi dublikatlarni (label + input) olib tashlash
  return out.filter((c) => !(c.el.tagName === 'LABEL' && out.some((o) => o !== c && c.el.contains(o.el) && Math.abs(o.rect.left - c.rect.left) < 4 && Math.abs(o.rect.top - c.rect.top) < 4)));
}

export function activate(el: HTMLElement) {
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file'].includes((el as HTMLInputElement).type))) { el.focus(); return; }
  el.click();
}

/** Asosiy aylantiriladigan maydon: viewport markazidagi elementdan yuqoriga qarab. */
export function scrollTarget(doc: Document = document): HTMLElement {
  const win = doc.defaultView ?? window;
  const start = (doc.elementFromPoint(win.innerWidth * 0.6, win.innerHeight * 0.5) as HTMLElement | null) ?? doc.body;
  for (let el: HTMLElement | null = start; el && el !== doc.body; el = el.parentElement) {
    const oy = win.getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 2) return el;
  }
  return (doc.scrollingElement as HTMLElement) ?? doc.documentElement;
}

export const HELP_ROWS: [string, string][] = [
  ['F / Shift+F', 'Havola belgilarini ko‘rsatish (tugma, maydon, jadval qatori)'],
  ['A–L harflari', 'Belgini tanlash; Backspace — o‘chirish; Esc — bekor qilish'],
  ['j / k', 'Pastga / yuqoriga aylantirish'],
  ['gg / G', 'Eng tepaga / eng pastga'],
  ['H / L', 'Oldingi / keyingi ekran'],
  ['/', 'Xabar yoki qidiruv maydoniga o‘tish'],
  ['?', 'Shu yordamni ko‘rsatish / yopish'],
  ['Ctrl+Shift+F', 'Nvim panelini ochish'],
];

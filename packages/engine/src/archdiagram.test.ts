import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { archMermaid, layoutArch, archSvg, mdToHtml, upsertSxema, SXEMA_START, SXEMA_END, NODE_H, type ArchModule } from '@gooma/shared';
import { writeSxema } from './archdiagram.js';

const m = (id: string, name: string, layer: string, dependsOn: string[] = [], status: ArchModule['status'] = 'planned', progress = 0, ownerRole: ArchModule['ownerRole'] = 'backend'): ArchModule => ({ id, name, layer, ownerRole, status, progress, dependsOn });
const mods = [m('db', 'Baza', 'Baza'), m('api', 'API', 'API', ['db'], 'in_progress', 40), m('ui', 'UI "x"', 'UI', ['api'], 'done', 100, 'frontend'), m('mob', 'Mobil', 'UI', ['api'], 'blocked', 5, 'mobile'), m('x', 'Boshqa', 'Docs', ['ui', 'mob'], 'planned', 0, 'pm')];

describe('mermaid', () => {
  const t = archMermaid(mods);
  it('guruhlar, yorliqlar, bog‘liqlik, holat', () => {
    expect(t.startsWith('flowchart LR')).toBe(true);
    for (const g of ['Frontend', 'Backend', 'Baza', 'Mobil', 'Boshqa']) expect(t).toContain(`subgraph g_${g}["${g}"]`);
    expect(t).toContain('· 40%"]');
    expect(t).toContain('m0 --> m1');
    expect(t).toMatch(/class m1 in_progress/);
    expect(t).not.toContain('"x"');
  });
});

describe('layout', () => {
  const L = layoutArch(mods);
  it('bog‘liqlik chapdan o‘ngga', () => {
    const at = new Map(L.nodes.map((n) => [n.id, n]));
    for (const mod of mods) for (const d of mod.dependsOn) { const a = at.get(d)!, b = at.get(mod.id)!; expect(a.x + a.w <= b.x || a.y + a.h <= b.y).toBe(true); }
    expect(L.width / L.height).toBeLessThanOrEqual(2.6);
    expect(L.edges).toHaveLength(5);
  });
  it('ustma-ust tushmaydi', () => {
    for (const a of L.nodes) for (const b of L.nodes) if (a !== b) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
    expect(L.height).toBeGreaterThanOrEqual(NODE_H);
  });
  it('sikl va noma’lum bog‘liqlikda yiqilmaydi', () => {
    const cyc = [m('a', 'A', 'API', ['b', 'zz']), m('b', 'B', 'API', ['a'])];
    const l = layoutArch(cyc);
    expect(l.nodes).toHaveLength(2);
    expect(archSvg(l)).toContain('<svg');
  });
  it('SVG xavfsiz', () => { expect(archSvg(layoutArch([m('a', '<script>', 'API')]))).not.toContain('<script>'); });
});

describe('uzun zanjir o‘raladi', () => {
  const chain = Array.from({ length: 9 }, (_, i) => m('c' + i, 'Modul ' + i, 'API', i ? ['c' + (i - 1)] : []));
  const L = layoutArch(chain);
  it('aspekt ~16:10, ustma-ust tushmaydi, dep oldingi qator yoki chapda', () => {
    expect(L.width / L.height).toBeLessThanOrEqual(2.6);
    const at = new Map(L.nodes.map((n) => [n.id, n]));
    for (let i = 1; i < 9; i++) { const a = at.get('c' + (i - 1))!, b = at.get('c' + i)!; expect(a.y + a.h <= b.y || a.x + a.w <= b.x).toBe(true); }
    for (const a of L.nodes) for (const b of L.nodes) if (a !== b) expect(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false);
    expect(L.edges).toHaveLength(8);
  });
});

describe('sxema bo‘limi', () => {
  it('idempotent va almashtiradi', () => {
    const a = upsertSxema('# T\n\ntext\n', mods);
    expect(a).toContain(SXEMA_START); expect(a).toContain('```mermaid'); expect(a.endsWith(`${SXEMA_END}\n`)).toBe(true);
    expect(upsertSxema(a, mods)).toBe(a);
    const b = upsertSxema(a + '\n## Keyin\nx\n', [m('q', 'Q', 'API')]);
    expect(b.match(/gooma:sxema -->/g)).toHaveLength(2);
    expect(b).toContain('## Keyin'); expect(b).not.toContain('Baza ·');
  });
  it('fayl: yo‘q bo‘lsa tegmaydi, bor bo‘lsa yozadi', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'arch-'));
    expect(await writeSxema(dir, mods)).toBe(false);
    await mkdir(join(dir, 'docs')); await writeFile(join(dir, 'docs/ARXITEKTURA.md'), '# A\n');
    expect(await writeSxema(dir, mods)).toBe(true);
    expect(await writeSxema(dir, mods)).toBe(false);
    expect(await readFile(join(dir, 'docs/ARXITEKTURA.md'), 'utf8')).toContain('flowchart LR');
  });
  it('mdToHtml xom HTML o‘tkazmaydi', () => { expect(mdToHtml('# a\n<img src=x onerror=1>\n| a |\n|---|\n| b |')).not.toContain('<img'); });
});

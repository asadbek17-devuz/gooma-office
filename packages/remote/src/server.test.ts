import { describe, it, expect } from 'vitest';
import WebSocket from 'ws';
import type { EngineCommand } from '@gooma/shared';
import { startRemoteServer } from './index';
import { Channel, authProof, b64, deriveKeys, newSecret, randomBytes, secretFrom, toHex, unb64 } from './crypto';

const mk = async () => {
  const sent: EngineCommand[] = [];
  const s = await startRemoteServer({ host: '127.0.0.1', port: 0, listProjects: async () => [], send: async (c) => { sent.push(c); } });
  return { s, sent };
};
const open = (url: string) => new Promise<WebSocket>((res, rej) => { const w = new WebSocket(url); w.on('open', () => res(w)); w.on('error', rej); });
const nextRaw = (w: WebSocket) => new Promise<string>((res) => w.once('message', (d) => res(d.toString())));
const closed = (w: WebSocket) => new Promise<number>((r) => w.once('close', (c) => r(c)));

/** Haqiqiy mijoz oqimi: challenge -> proof -> shifrlangan kanal */
export async function connect(port: number, secretHex: string) {
  const w = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const first = nextRaw(w);
  await new Promise<void>((res, rej) => { w.on('open', () => res()); w.on('error', rej); });
  const ch = JSON.parse(await first) as { t: string; n: string };
  const secret = secretFrom(secretHex), sn = unb64(ch.n), cn = randomBytes(32);
  const k = deriveKeys(secret, sn, cn);
  const chan = new Channel(k.c2s, k.s2c);
  const p = nextRaw(w);
  w.send(JSON.stringify({ t: 'auth', cn: b64(cn), proof: b64(authProof(secret, sn, cn)) }));
  const ready = await Promise.race([p, closed(w)]);
  return { w, chan, ready: typeof ready === 'string' ? (chan.open(ready) as any) : null, code: typeof ready === 'number' ? ready : null };
}
const nextMsg = async (c: { w: WebSocket; chan: Channel }) => c.chan.open(await nextRaw(c.w)) as any;

describe('remote', () => {
  it('noto‘g‘ri sir rad etiladi', async () => {
    const { s } = await mk();
    const c = await connect(s.port, toHex(newSecret()));
    expect(c.code).toBe(4401);
    expect(c.ready).toBeNull();
    await s.stop();
  });
  it('?token= yo‘li yo‘q, auth’siz xabar yopadi', async () => {
    const { s } = await mk();
    const w = new WebSocket(`ws://127.0.0.1:${s.port}/ws?token=${s.token}`);
    await new Promise((r) => w.once('message', r)); // challenge
    w.send(JSON.stringify({ t: 'cmd', cmd: { type: 'project.pause', projectId: 'p' } }));
    expect(await closed(w)).toBe(4401);
    await s.stop();
  });
  it('buyruq, broadcast va shifrlash', async () => {
    const { s, sent } = await mk();
    const c = await connect(s.port, s.token);
    expect(c.ready.t).toBe('ready');
    c.w.send(c.chan.seal({ t: 'cmd', cmd: { type: 'user.prompt', projectId: 'p', text: 'salom' } }));
    c.w.send(c.chan.seal({ t: 'cmd', cmd: { type: 'project.create', name: 'x', path: '/', team: {} } }));
    expect((await nextMsg(c)).t).toBe('error');
    expect(sent).toEqual([{ type: 'user.prompt', projectId: 'p', text: 'salom' }]);
    const ev = nextRaw(c.w);
    s.broadcast({ type: 'feed', at: 'now', who: 'PM', text: 'maxfiy-matn' });
    const frame = await ev;
    expect(frame).not.toContain('maxfiy');
    expect((c.chan.open(frame) as any).event.text).toBe('maxfiy-matn');
    expect(s.pairingUrl).toContain('#t=' + s.token);
    expect(s.qrDataUrl.startsWith('data:image/png')).toBe(true);
    c.w.close();
    await s.stop();
  });
  it('buzilgan shifrmatn ulanishni yopadi', async () => {
    const { s, sent } = await mk();
    const c = await connect(s.port, s.token);
    const frame = c.chan.seal({ t: 'cmd', cmd: { type: 'project.pause', projectId: 'p' } });
    const raw = unb64(frame); raw[30] ^= 1;
    const cl = closed(c.w);
    c.w.send(b64(raw));
    expect(await cl).toBe(4400);
    expect(sent).toEqual([]);
    await s.stop();
  });
  it('takror (replay) kadr rad etiladi', async () => {
    const { s, sent } = await mk();
    const c = await connect(s.port, s.token);
    const frame = c.chan.seal({ t: 'cmd', cmd: { type: 'project.pause', projectId: 'p' } });
    c.w.send(frame);
    await new Promise((r) => setTimeout(r, 50));
    expect(sent.length).toBe(1);
    const cl = closed(c.w);
    c.w.send(frame);
    expect(await cl).toBe(4400);
    expect(sent.length).toBe(1);
    await s.stop();
  });
});

describe('dev', () => {
  it('demo hodisalar oqadi', async () => {
    const { startDev } = await import('./dev');
    const d = await startDev(0);
    const c = await connect(d.srv.port, d.srv.token);
    expect(c.ready.t).toBe('ready');
    expect(c.ready.projects.length).toBe(1);
    expect(c.ready.history.length).toBeGreaterThan(0);
    c.w.close();
    await d.stop();
  });
});

describe('remote devices', () => {
  it('qurilmalar ro‘yxati va kick', async () => {
    const { s } = await mk();
    const c = await connect(s.port, s.token);
    expect(c.ready?.t).toBe('ready');
    const d = s.devices();
    expect(d).toHaveLength(1);
    expect(d[0].ip).toMatch(/127\.0\.0\.1/);
    expect(s.clients).toBe(1);
    const gone = closed(c.w);
    expect(s.kick(d[0].id)).toBe(true);
    expect(await gone).toBe(4403);
    expect(s.devices()).toHaveLength(0);
    expect(s.kick('yoq')).toBe(false);
    await s.stop();
  });
});

describe('plan.* buyruqlari allow-list', () => {
  it('approve/revise/cancel qabul qilinadi, noto\'g\'ri shakl rad etiladi', async () => {
    const { validateCommand } = await import('./index');
    expect(validateCommand({ type: 'plan.approve', projectId: 'p' })).toEqual({ type: 'plan.approve', projectId: 'p' });
    const a: any = validateCommand({ type: 'plan.approve', projectId: 'p', stack: { database: { choice: 'SQLite', alternatives: ['x'], evil: 1 } } });
    expect(a.stack.database).toEqual({ choice: 'SQLite', alternatives: [] });
    expect(validateCommand({ type: 'plan.revise', projectId: 'p', text: 'Admin qo\'sh' })).toEqual({ type: 'plan.revise', projectId: 'p', text: 'Admin qo\'sh' });
    expect(validateCommand({ type: 'plan.revise', projectId: 'p', text: '  ' })).toBeNull();
    expect(validateCommand({ type: 'plan.cancel', projectId: 'p' })).toEqual({ type: 'plan.cancel', projectId: 'p' });
    expect(validateCommand({ type: 'plan.cancel' })).toBeNull();
    expect(validateCommand({ type: 'plan.approve', projectId: 'p', stack: 'x' })).toBeNull();
  });
});

describe('cross-origin (telefon bir nechta kompyuterga ulanadi)', () => {
  const origin = { origin: 'http://192.168.1.50:47321' };
  const handshake = async (port: number, secretHex: string) => {
    const w = new WebSocket(`ws://127.0.0.1:${port}/ws`, origin);
    const first = nextRaw(w);
    await new Promise<void>((res, rej) => { w.on('open', () => res()); w.on('error', rej); });
    const ch = JSON.parse(await first) as { n: string };
    const secret = secretFrom(secretHex), sn = unb64(ch.n), cn = randomBytes(32);
    const k = deriveKeys(secret, sn, cn); const chan = new Channel(k.c2s, k.s2c);
    const p = nextRaw(w);
    w.send(JSON.stringify({ t: 'auth', cn: b64(cn), proof: b64(authProof(secret, sn, cn)) }));
    const r = await Promise.race([p, closed(w)]);
    return { w, ready: typeof r === 'string' ? (chan.open(r) as any) : null, code: typeof r === 'number' ? r : null };
  };
  it('begona Origin + to‘g‘ri sir ulanadi, sirsiz rad etiladi', async () => {
    const { s } = await mk();
    const ok = await handshake(s.port, s.token);
    expect(ok.ready.t).toBe('ready'); expect(typeof ok.ready.name).toBe('string');
    ok.w.close();
    const bad = await handshake(s.port, toHex(newSecret()));
    expect(bad.code).toBe(4401); expect(bad.ready).toBeNull();
    const w = new WebSocket(`ws://127.0.0.1:${s.port}/ws`, origin);
    await new Promise((r) => w.once('message', r));
    w.send(JSON.stringify({ t: 'cmd', cmd: { type: 'project.pause', projectId: 'p' } }));
    expect(await closed(w)).toBe(4401);
    await s.stop();
  });
});

describe('telefondan loyiha yaratish', () => {
  it('slug, to‘qnashuv, GitHub URL qat’iy', async () => {
    const { slugify, pickProjectDir, parseGithubUrl, validateCreate } = await import('./create');
    expect(slugify('Mening Yangi Loyiham!')).toBe('mening-yangi-loyiham');
    expect(slugify('../../etc')).toBe('etc');
    expect(slugify('!!!')).toBe('loyiha');
    const taken = new Set(['/h/gooma-loyihalar/todo', '/h/gooma-loyihalar/todo-2']);
    expect(pickProjectDir('/h', 'Todo', (p) => taken.has(p))).toBe('/h/gooma-loyihalar/todo-3');
    expect(pickProjectDir('/h', 'Yangi', () => false)).toBe('/h/gooma-loyihalar/yangi');
    expect(parseGithubUrl('https://github.com/a/b')).toBe('https://github.com/a/b.git');
    for (const bad of ['http://github.com/a/b', 'https://evil.com/a/b', 'https://github.com.evil.com/a/b', '--upload-pack=x', 'https://x@github.com/a/b', 'https://github.com/a/b?x=1', 'https://github.com/-a/b', 'file:///etc', 'https://github.com/a/b c'])
      expect(parseGithubUrl(bad), bad).toBeNull();
    expect(validateCreate({ type: 'project.create', name: 'x', preset: 'small', path: '/etc' })).toEqual({ error: 'Yo‘lni telefon belgilay olmaydi' });
    expect(validateCreate({ type: 'project.create', name: 'x', preset: 'huge' })).toHaveProperty('error');
  });
  it('yo‘l rad etiladi; to‘g‘ri so‘rov createProject ga boradi', async () => {
    const made: any[] = [];
    const s = await startRemoteServer({ host: '127.0.0.1', port: 0, listProjects: async () => [], send: async () => {},
      createProject: async (r) => { made.push(r); return { project: { id: 'p9', name: r.name } as any }; } });
    const c = await connect(s.port, s.token);
    c.w.send(c.chan.seal({ t: 'cmd', cmd: { type: 'project.create', name: 'x', preset: 'small', path: '/tmp/x' } }));
    expect((await nextMsg(c)).t).toBe('error');
    expect(made).toEqual([]);
    c.w.send(c.chan.seal({ t: 'cmd', cmd: { type: 'project.create', name: ' Sayt ', goal: 'Landing', preset: 'mid' } }));
    const r = await nextMsg(c);
    expect(r.t).toBe('created'); expect(r.project.id).toBe('p9');
    expect(made).toEqual([{ name: 'Sayt', goal: 'Landing', preset: 'mid', cloneUrl: undefined }]);
    c.w.close(); await s.stop();
  });
});

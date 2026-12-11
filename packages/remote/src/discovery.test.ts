import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { candidateOrder, fetchLatestUrl, openUrl, publishUrl, sealUrl, sha256, topicFor } from './discovery';
import { originAllowed } from './index';
import { Tunnel, assetName, findCloudflared, parseTunnelUrl } from './tunnel';

const S = 'ab'.repeat(32);
describe('discovery', () => {
  it('sha256 va topic', () => {
    for (const t of ['', 'abc', 'x'.repeat(200)]) expect(Buffer.from(sha256(Buffer.from(t))).toString('hex')).toBe(createHash('sha256').update(t).digest('hex'));
    expect(topicFor(S)).toBe(createHash('sha256').update('gooma-topic:' + S).digest('hex').slice(0, 32));
    expect(topicFor(S)).not.toBe(topicFor('cd'.repeat(32)));
  });
  it('shifrlash roundtrip; begona kalit va noto‘g‘ri host rad', () => {
    const m = sealUrl(S, { url: 'https://abc-def.trycloudflare.com', at: 5 });
    expect(m).not.toContain('trycloudflare');
    expect(openUrl(S, m)).toEqual({ url: 'https://abc-def.trycloudflare.com', at: 5 });
    expect(openUrl('cd'.repeat(32), m)).toBeNull();
    expect(openUrl(S, sealUrl(S, { url: 'https://evil.com', at: 1 }))).toBeNull();
  });
  it('publish/fetch eng yangisini oladi', async () => {
    const posts: string[] = [];
    await publishUrl(S, 'https://a-b.trycloudflare.com', async (_u, i) => { posts.push(i!.body!); return { ok: true, text: async () => '' }; }, 10);
    const old = sealUrl(S, { url: 'https://old-x.trycloudflare.com', at: 1 });
    const body = [old, posts[0], 'garbage'].map((m) => JSON.stringify({ event: 'message', message: m })).join('\n');
    const n = await fetchLatestUrl(S, async () => ({ ok: true, text: async () => body }));
    expect(n?.url).toBe('https://a-b.trycloudflare.com');
  });
  it('ulanish tartibi: LAN, oxirgi tunnel, topilgan, qo‘lda', () => {
    const o = candidateOrder({ host: '192.168.1.5:47321', lastTunnelUrl: 'https://a.trycloudflare.com', manualUrl: 'https://m.trycloudflare.com' }, 'https://n.trycloudflare.com');
    expect(o.map((x) => x.url)).toEqual(['192.168.1.5:47321', 'https://a.trycloudflare.com', 'https://n.trycloudflare.com', 'https://m.trycloudflare.com']);
    expect(o[0].kind).toBe('lan'); expect(o[1].kind).toBe('tunnel');
  });
});

describe('relay kalit / origin', () => {
  it('topic va kalit shartnomasi, secretbox roundtrip', async () => {
    const nacl = (await import('tweetnacl')).default;
    const key = createHash('sha256').update('gooma-relay:' + S).digest().subarray(0, 32);
    const m = sealUrl(S, { url: 'https://abc-def.trycloudflare.com', at: 7 });
    const raw = Buffer.from(m, 'base64');
    const pt = nacl.secretbox.open(new Uint8Array(raw.subarray(24)), new Uint8Array(raw.subarray(0, 24)), new Uint8Array(key));
    expect(JSON.parse(Buffer.from(pt!).toString())).toEqual({ url: 'https://abc-def.trycloudflare.com', at: 7 });
  });
  it('WS origin ruxsati', () => {
    const pages = 'https://asadbek17-devuz.github.io';
    for (const o of [undefined, pages, 'https://a-b.trycloudflare.com', 'http://192.168.1.5:47321', 'http://localhost:5173', 'capacitor://localhost']) expect(originAllowed(o, 'x:1')).toBe(true);
    for (const o of ['https://evil.com', 'http://a-b.trycloudflare.com', 'https://trycloudflare.com.evil.com', 'https://other.github.io', 'null', 'garbage']) expect(originAllowed(o, 'x:1')).toBe(false);
    expect(originAllowed('https://q.example.org', 'q.example.org')).toBe(true);
  });
});

describe('tunnel', () => {
  it('stderr dan URL', () => {
    const s = '2026-01-01 INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):\n2026-01-01 INF |  https://quiet-river-1234.trycloudflare.com  |';
    expect(parseTunnelUrl(s)).toBe('https://quiet-river-1234.trycloudflare.com');
    expect(parseTunnelUrl('nothing')).toBeNull();
  });
  it('binar qidirish va asset', () => {
    expect(findCloudflared('/b', '/usr/bin:/x', false, (p) => p === '/b/cloudflared')).toBe('/b/cloudflared');
    expect(findCloudflared('/b', '/x', false, () => false)).toBeNull();
    expect(assetName('linux', 'x64')).toBe('cloudflared-linux-amd64'); expect(assetName('darwin', 'arm64')).toBeNull();
  });
  it('mock jarayon: URL, o‘lsa qayta ishga tushadi', async () => {
    const { EventEmitter } = await import('node:events');
    const procs: any[] = []; const log: string[] = [];
    const t = new Tunnel({ port: () => 1, bin: () => '/bin/cf', restartMs: 5, onChange: (s, u) => log.push(`${s}:${u ?? ''}`),
      spawn: () => { const e: any = new EventEmitter(); e.stderr = new EventEmitter(); e.stdout = new EventEmitter(); e.kill = () => {}; procs.push(e); return e; } });
    t.start(); procs[0].stderr.emit('data', 'https://one-two.trycloudflare.com');
    expect(t.url).toBe('https://one-two.trycloudflare.com');
    procs[0].emit('exit'); await new Promise((r) => setTimeout(r, 30));
    expect(procs.length).toBe(2); procs[1].stderr.emit('data', 'https://tre-four.trycloudflare.com');
    expect(t.state).toBe('on'); t.stop(); expect(t.state).toBe('off');
    const m = new Tunnel({ port: () => 1, bin: () => null, onChange: () => {} }); m.start(); expect(m.state).toBe('missing');
  });
});

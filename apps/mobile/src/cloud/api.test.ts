import { describe, expect, it } from 'vitest';
import { GithubClient, CloudError, describeError, plainText } from './api';

type Call = { url: string; method: string; body?: any; headers: Record<string, string> };
function mockFetch(routes: Record<string, (c: Call) => { status?: number; json?: unknown; headers?: Record<string, string> }>) {
  const calls: Call[] = [];
  const f = (async (url: string, init: any = {}) => {
    const c: Call = { url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : undefined, headers: init.headers };
    calls.push(c);
    const key = Object.keys(routes).find((k) => { const [m, p] = k.split(' '); return m === c.method && c.url.includes(p); });
    const r = key ? routes[key](c) : { status: 404, json: { message: 'Not Found' } };
    const h = new Headers(r.headers);
    return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, headers: h, json: async () => r.json } as unknown as Response;
  }) as unknown as typeof fetch;
  return { f, calls };
}
const t = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString();
const issue = (number: number, extra: object = {}) => ({ number, title: `T${number}`, state: 'open', created_at: t(number), updated_at: t(number), html_url: `u${number}`, labels: [{ name: 'gooma' }], ...extra });
const run = (id: number, issueN: number, status: string, conclusion: string | null, day: number) => ({ id, display_title: `gooma #${issueN}`, name: 'Gooma Bulut', status, conclusion, created_at: t(day), html_url: `r${id}` });

describe('GithubClient', () => {
  it('ro‘yxat: holatlar run/PR dan, yangisi birinchi, sarlavhalar to‘g‘ri', async () => {
    const { f, calls } = mockFetch({
      'GET /issues?': () => ({ json: [issue(1), issue(2), issue(3), issue(4), issue(5), issue(6, { pull_request: {} }), issue(7, { state: 'closed' })] }),
      'GET /actions/workflows': () => ({ json: { workflow_runs: [
        run(10, 2, 'in_progress', null, 5), run(11, 3, 'completed', 'success', 5), run(12, 4, 'completed', 'failure', 5), run(13, 1, 'queued', null, 5), run(14, 5, 'completed', 'success', 5) ] } }),
      'GET /pulls?': () => ({ json: [{ number: 20, title: 'x', state: 'closed', merged_at: t(9), html_url: 'p20', head: { ref: 'claude/issue-5-abc' } }, { number: 21, title: 'y', state: 'open', html_url: 'p21', head: { ref: 'claude/issue-3-xyz' } }] }),
    });
    const tasks = await new GithubClient('ali/app', 'tok', f).listTasks();
    expect(tasks.map((x) => [x.number, x.status])).toEqual([[7, 'closed'], [5, 'merged'], [4, 'error'], [3, 'ready'], [2, 'running'], [1, 'queued']]);
    expect(tasks.find((x) => x.number === 3)?.prNumber).toBe(21);
    expect(calls[0].headers.Authorization).toBe('Bearer tok');
    expect(calls[0].headers.Accept).toBe('application/vnd.github+json');
    expect(calls.some((c) => c.url.includes('labels=gooma'))).toBe(true);
  });
  it('run PR raqami bo‘yicha (Tuzat) ham vazifaga bog‘lanadi', async () => {
    const { f } = mockFetch({
      'GET /issues?': () => ({ json: [issue(3)] }),
      'GET /actions/workflows': () => ({ json: { workflow_runs: [run(1, 3, 'completed', 'success', 2), run(2, 21, 'in_progress', null, 6)] } }),
      'GET /pulls?': () => ({ json: [{ number: 21, title: 'y', state: 'open', html_url: 'p21', head: { ref: 'claude/issue-3-xyz' } }] }),
    });
    expect((await new GithubClient('a/b', 't', f).listTasks())[0].status).toBe('running');
  });
  it('yangi vazifa: gooma yorlig‘i bilan issue', async () => {
    const { f, calls } = mockFetch({ 'POST /labels': () => ({ status: 201, json: {} }), 'POST /issues': () => ({ status: 201, json: { number: 42 } }) });
    expect(await new GithubClient('a/b', 't', f).createTask('  Sarlavha ', 'tavsif')).toBe(42);
    const is = calls.find((c) => c.url.endsWith('/issues'))!;
    expect(is.body).toEqual({ title: 'Sarlavha', body: 'tavsif', labels: ['gooma', 'model:opus'] });
    expect(is.url).toBe('https://api.github.com/repos/a/b/issues');
    expect(calls[0].url).toMatch(/\/labels$/); expect(calls[0].body).toMatchObject({ name: 'model:opus' });
  });
  it('model tanlovi yorliq sifatida; yorliq mavjud (422) bo‘lsa e‘tiborsiz', async () => {
    const { f, calls } = mockFetch({ 'POST /labels': () => ({ status: 422, json: { message: 'Validation Failed' } }), 'POST /issues': () => ({ status: 201, json: { number: 5 } }) });
    const c = new GithubClient('a/b', 't', f);
    expect(await c.createTask('T', '', [], undefined, 'sonnet')).toBe(5);
    expect(await c.createTask('T', '', [], undefined, 'haiku')).toBe(5);
    expect(calls.filter((x) => x.url.endsWith('/issues')).map((x) => x.body.labels)).toEqual([['gooma', 'model:sonnet'], ['gooma', 'model:haiku']]);
  });
  it('merge squash va branch o‘chirish; tuzat @claude; bekor qilish', async () => {
    const { f, calls } = mockFetch({
      'GET /pulls/9': () => ({ json: { number: 9, head: { ref: 'claude/issue-3-x' } } }),
      'PUT /pulls/9/merge': () => ({ json: { merged: true } }),
      'DELETE /git/refs': () => ({ status: 204 }),
      'POST /issues/9/comments': () => ({ status: 201, json: {} }),
      'PATCH /issues/3': () => ({ json: {} }),
    });
    const c = new GithubClient('a/b', 't', f);
    await c.merge(9); await c.fix(9, 'tugmani kattalashtir'); await c.close(3);
    expect(calls.find((x) => x.method === 'PUT')!.body).toEqual({ merge_method: 'squash' });
    expect(calls.find((x) => x.method === 'DELETE')!.url).toContain('/git/refs/heads/claude/issue-3-x');
    expect(calls.find((x) => x.url.endsWith('/issues/9/comments'))!.body).toEqual({ body: '@claude tugmani kattalashtir' });
    expect(calls.find((x) => x.method === 'PATCH')!.body).toMatchObject({ state: 'closed' });
  });
  it('tafsilot: kuzatuv izohi, run, fayllar +/-', async () => {
    const { f } = mockFetch({
      'GET /issues/3/comments': () => ({ json: [{ body: 'salom', html_url: 'c1', user: { type: 'User', login: 'ali' }, created_at: t(1) }, { body: '<!-- x -->**Ishlayapti**\n- [x] reja', html_url: 'c2', user: { type: 'Bot', login: 'claude[bot]' }, created_at: t(2) }] }),
      'GET /issues/3': () => ({ json: issue(3, { body: 'mazmun' }) }),
      'GET /actions/workflows': () => ({ json: { workflow_runs: [run(1, 3, 'completed', 'success', 2)] } }),
      'GET /pulls?': () => ({ json: [{ number: 21, title: 'y', state: 'open', html_url: 'p21', head: { ref: 'claude/issue-3-xyz' } }] }),
      'GET /pulls/21/files': () => ({ json: [{ filename: 'a.ts', additions: 10, deletions: 2, status: 'modified' }, { filename: 'b.ts', additions: 5, deletions: 0, status: 'added' }] }),
    });
    const d = await new GithubClient('a/b', 't', f).getTask(3);
    expect(d.comment).toBe('Ishlayapti\n- [x] reja');
    expect(d.status).toBe('ready'); expect(d.run?.id).toBe(1);
    expect([d.files.length, d.additions, d.deletions]).toEqual([2, 15, 2]);
  });
  it('xatolar o‘zbekcha: 401, limit, 403, 404, tarmoq', async () => {
    const mk = (status: number, headers: Record<string, string> = {}) => new GithubClient('a/b', 't', mockFetch({ 'GET /issues': () => ({ status, json: { message: 'x' }, headers }) }).f).listTasks();
    await expect(mk(401)).rejects.toThrow(/Token yaroqsiz/);
    await expect(mk(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' })).rejects.toThrow(/limiti tugadi/);
    await expect(mk(403)).rejects.toThrow(/Ruxsat yetarli emas/);
    await expect(mk(404)).rejects.toThrow(/topilmadi/);
    const net = new GithubClient('a/b', 't', (async () => { throw new TypeError('x'); }) as unknown as typeof fetch);
    await expect(net.listTasks()).rejects.toBeInstanceOf(CloudError);
    await expect(net.listTasks()).rejects.toThrow(/Internet/);
    expect(describeError(500, new Headers())).toMatch(/GitHub vaqtincha/);
  });
  it('noto‘g‘ri repo nomi', () => { expect(() => new GithubClient('xato', 't')).toThrow(/Repo nomi/); });
  it('plainText', () => { expect(plainText('<!-- a -->**x** [l](http://u)')).toBe('x l (http://u)'); });
});

import { attachmentName, issueBody } from './api';
import { fitSize, prepareImage, ImageError, type ImageIO } from './image';

const io = (w: number, h: number, jpegLen = 1000): ImageIO & { enc: number[][] } => {
  const enc: number[][] = [];
  return { enc, size: async () => ({ w, h }), bytes: async (f) => new Uint8Array(await (f as Blob).arrayBuffer()), encodeJpeg: async (_f, ww, hh) => { enc.push([ww, hh]); return new Uint8Array(jpegLen); } };
};
describe('rasm biriktirish', () => {
  it('fitSize eng uzun tomonni 1600 ga keltiradi', () => {
    expect(fitSize(4000, 3000)).toEqual({ w: 1600, h: 1200 });
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 });
  });
  it('katta rasm JPEG ga kichraytiriladi, kichik PNG qoladi, juda katta rad etiladi', async () => {
    const big = io(4000, 2000); const r = await prepareImage(new Blob([new Uint8Array(10)], { type: 'image/jpeg' }), big);
    expect(r.ext).toBe('jpg'); expect(big.enc[0]).toEqual([1600, 800]);
    const small = io(500, 400); const p = await prepareImage(new Blob([new Uint8Array(100)], { type: 'image/png' }), small);
    expect(p.ext).toBe('png'); expect(small.enc.length).toBe(0); expect(p.bytes).toBe(100);
    await expect(prepareImage(new Blob([new Uint8Array(10)], { type: 'image/jpeg' }), io(100, 100, 5 * 1024 * 1024))).rejects.toThrow(ImageError);
  });
  it('yuklash: contents PUT, keyin issue matnida rasm va Rasm fayli qatori', async () => {
    const { f, calls } = mockFetch({
      'POST /labels': () => ({ status: 201, json: {} }),
      'PUT /contents/.gooma/attachments/': (c) => ({ status: 201, json: { content: { html_url: `https://github.com/ali/app/blob/main/${c.url.split('/contents/')[1]}` } } }),
      'POST /issues': () => ({ status: 201, json: { number: 7 } }),
    });
    const prog: string[] = [];
    const n = await new GithubClient('ali/app', 'tok', f).createTask('T', 'tavsif', [{ ext: 'jpg', base64: 'QUJD', bytes: 3 }, { ext: 'png', base64: 'REVG', bytes: 3 }], (d, t) => prog.push(`${d}/${t}`));
    expect(n).toBe(7); expect(prog).toEqual(['1/2', '2/2']);
    const puts = calls.filter((c) => c.method === 'PUT');
    expect(puts.length).toBe(2); expect(puts[0].body).toMatchObject({ message: 'gooma: rasm biriktirildi', content: 'QUJD' }); expect(puts[0].body.branch).toBeUndefined();
    expect(puts[0].url).toMatch(/\/contents\/\.gooma\/attachments\/\d{8}-\d{6}-[a-z0-9]+\.jpg$/);
    const body: string = calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues'))!.body.body;
    expect(body).toContain('tavsif'); expect((body.match(/!\[rasm\]\(https:\/\/github\.com\/ali\/app\/blob\/main\/\.gooma\/attachments\/.+\?raw=true\)/g) ?? []).length).toBe(2);
    expect((body.match(/^Rasm fayli: \.gooma\/attachments\/\S+$/gm) ?? []).length).toBe(2);
    expect(calls.some((c) => JSON.stringify(c).includes('tok') && c.headers.Authorization !== 'Bearer tok')).toBe(false);
  });
  it('yuklash xatosi o‘zbekcha va issue yaratilmaydi; 4 tadan ko‘pi rad', async () => {
    const { f, calls } = mockFetch({ 'PUT /contents/': () => ({ status: 403, json: { message: 'Resource not accessible' } }) });
    await expect(new GithubClient('a/b', 't', f).createTask('T', '', [{ ext: 'jpg', base64: 'QQ==', bytes: 1 }])).rejects.toThrow(/Rasm yuklanmadi \(1\/1\)/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await expect(new GithubClient('a/b', 't', f).createTask('T', '', Array(5).fill({ ext: 'jpg', base64: 'QQ==', bytes: 1 }))).rejects.toThrow(/4 ta/);
    expect(attachmentName('png', new Date(Date.UTC(2026, 0, 2, 3, 4, 5)), 'abc')).toBe('20260102-030405-abc.png');
    expect(issueBody('x', [])).toBe('x');
  });
});

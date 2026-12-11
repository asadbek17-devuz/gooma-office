// Demo rejimi (?mock=cloud): api.github.com o'rniga xotiradagi soxta server. Haqiqiy tarmoq so'rovi yo'q.
const ago = (min: number) => new Date(Date.now() - min * 60000).toISOString();
export function createMockFetch(): typeof fetch {
  const issues: any[] = [
    { number: 14, title: 'Savat sahifasida jami summani ko‘rsatish', body: 'Savat sahifasi pastida jami summa va "To‘lash" tugmasi bo‘lsin.', state: 'open', created_at: ago(8), updated_at: ago(2), html_url: '#', labels: [{ name: 'gooma' }] },
    { number: 13, title: 'Kirish sahifasiga “parolni unutdim” havolasi', body: 'Login formasi ostiga havola qo‘shing.', state: 'open', created_at: ago(95), updated_at: ago(60), html_url: '#', labels: [{ name: 'gooma' }] },
    { number: 12, title: 'Testlar xatosini tuzatish', body: 'cart.test.ts yiqilyapti.', state: 'open', created_at: ago(300), updated_at: ago(280), html_url: '#', labels: [{ name: 'gooma' }] },
    { number: 11, title: 'README ni yangilash', body: '', state: 'closed', created_at: ago(1500), updated_at: ago(1400), html_url: '#', labels: [{ name: 'gooma' }] },
  ];
  const runs: any[] = [
    { id: 1, display_title: 'gooma #14', name: 'Gooma Bulut', status: 'in_progress', conclusion: null, created_at: ago(7), html_url: '#' },
    { id: 2, display_title: 'gooma #13', name: 'Gooma Bulut', status: 'completed', conclusion: 'success', created_at: ago(90), html_url: '#' },
    { id: 3, display_title: 'gooma #12', name: 'Gooma Bulut', status: 'completed', conclusion: 'failure', created_at: ago(290), html_url: '#' },
  ];
  const pulls: any[] = [{ number: 15, title: 'Kirish: parolni unutdim', state: 'open', html_url: '#', head: { ref: 'claude/issue-13-ab12' }, body: 'Closes #13' }];
  const files = [{ filename: 'src/Login.tsx', additions: 24, deletions: 3, status: 'modified' }, { filename: 'src/ForgotLink.tsx', additions: 18, deletions: 0, status: 'added' }, { filename: 'src/Login.test.tsx', additions: 31, deletions: 0, status: 'added' }];
  const comment = (n: number) => n === 13
    ? { body: '**Claude ishini tugatdi**\n\n- [x] Login.tsx ni o‘qidim\n- [x] “Parolni unutdim” havolasini qo‘shdim\n- [x] Testlar o‘tdi (12/12)\n\n[PR ni ko‘rish](#)', html_url: '#', user: { type: 'Bot', login: 'claude[bot]' }, created_at: ago(70) }
    : { body: '**Claude ishlayapti...**\n\n- [x] Savat komponentini topdim\n- [ ] Jami summani hisoblash\n- [ ] Test yozish', html_url: '#', user: { type: 'Bot', login: 'claude[bot]' }, created_at: ago(5) };
  const res = (json: unknown, status = 200) => ({ ok: status < 400, status, headers: new Headers(), json: async () => json }) as unknown as Response;
  return (async (url: string, init: any = {}) => {
    await new Promise((r) => setTimeout(r, 120));
    const u = String(url).replace('https://api.github.com/repos/demo/loyiha', ''); const m = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : {};
    if (m === 'GET' && u.startsWith('/issues?')) return res(issues);
    if (m === 'GET' && u.startsWith('/actions/')) return res({ workflow_runs: runs });
    if (m === 'GET' && u.startsWith('/pulls?')) return res(pulls);
    let x: RegExpExecArray | null;
    if (m === 'GET' && (x = /^\/issues\/(\d+)\/comments/.exec(u))) return res([comment(Number(x[1]))]);
    if (m === 'GET' && (x = /^\/issues\/(\d+)$/.exec(u))) return res(issues.find((i) => i.number === Number(x![1])));
    if (m === 'GET' && /^\/pulls\/\d+\/files/.test(u)) return res(files);
    if (m === 'GET' && /^\/pulls\/\d+$/.test(u)) return res(pulls[0]);
    if (m === 'POST' && u === '/labels') return res({}, 201);
    if (m === 'POST' && u === '/issues') { const n = 15 + issues.length; issues.unshift({ number: n, title: body.title, body: body.body, state: 'open', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), html_url: '#', labels: [{ name: 'gooma' }] }); return res({ number: n }, 201); }
    if (m === 'PUT' && /\/merge$/.test(u)) { pulls[0].merged_at = new Date().toISOString(); return res({ merged: true }); }
    if (m === 'PATCH' && (x = /^\/issues\/(\d+)$/.exec(u))) { const i = issues.find((i) => i.number === Number(x![1])); if (i) i.state = 'closed'; return res({}); }
    return res({}, u === '' ? 200 : 201);
  }) as unknown as typeof fetch;
}

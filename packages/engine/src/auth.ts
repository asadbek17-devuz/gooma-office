import { spawn, execFile } from 'node:child_process';

export function authStatus(bin = 'claude', env?: Record<string, string>): Promise<{ loggedIn: boolean; account?: string }> {
  return new Promise((resolve) => {
    execFile(bin, ['auth', 'status'], { timeout: 15000, env: { ...process.env, ...env } }, (err, stdout) => {
      try {
        const j = JSON.parse(stdout);
        resolve({ loggedIn: !!j.loggedIn, account: j.email ?? j.account ?? undefined });
      } catch { resolve({ loggedIn: !err && /logged in/i.test(String(stdout)) }); }
    });
  });
}

// Claude akkauntidan chiqish (akkauntni almashtirish uchun).
export function logout(bin = 'claude', env?: Record<string, string>): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    execFile(bin, ['auth', 'logout'], { timeout: 30000, env: { ...process.env, ...env } }, (err) => resolve(err ? { ok: false, error: err.message } : { ok: true }));
  });
}

// Brauzerni ochadi (Claude/Gmail akkaunt). Testlarda chaqirilmaydi.
export function login(bin = 'claude', env?: Record<string, string>): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const c = spawn(bin, ['auth', 'login'], { stdio: 'ignore', env: { ...process.env, ...env } });
    const t = setTimeout(() => { c.kill('SIGTERM'); resolve({ ok: false, error: 'Vaqt tugadi' }); }, 10 * 60_000);
    c.on('error', (e) => { clearTimeout(t); resolve({ ok: false, error: e.message }); });
    c.on('close', (code) => { clearTimeout(t); resolve(code === 0 ? { ok: true } : { ok: false, error: `Kirish muvaffaqiyatsiz (kod ${code})` }); });
  });
}

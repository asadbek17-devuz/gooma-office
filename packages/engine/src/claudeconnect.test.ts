import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Cloud, type GhRunner } from './cloud.js';
import { allowedAuthUrl, connectClaude, parseToken, stripAnsi, type ConnectState } from './claudeconnect.js';

const TOKEN = 'sk-ant-oat01-' + 'AbCdEf0123_-'.repeat(8) + 'XyZ';
const fake = (body: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'gooma-fakeclaude-')); const f = join(dir, 'claude');
  writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f;
};
const printTok = `printf '\\033[2J\\033[1;32mWelcome\\033[0m\\r\\n'
printf 'Open: \\033[4mhttps://claude.ai/oauth/authorize?code=true&client_id=abc&redirect_uri=https%%3A%%2F%%2F\\r\\nconsole.anthropic.com%%2Foauth%%2Fcode%%2Fcallback&state=xyz\\033[0m\\r\\n'
printf 'Your token:\\r\\n\\033[0m%s\\r\\n\\033[1m%s\\033[0m\\r\\n%s\\r\\n\\r\\nStore this token securely.\\r\\n' '${TOKEN.slice(0, 40)}' '${TOKEN.slice(40, 80)}' '${TOKEN.slice(80)}'`;

describe('claude ulash', () => {
  it('ANSI va token o\'ralishi', () => {
    expect(stripAnsi('\x1b[1;32mA\x1b[0m\x1b]0;t\x07B\r\n')).toBe('AB\n');
    expect(parseToken(`x\n${TOKEN.slice(0, 40)}\n${TOKEN.slice(40)}\n\nStore this`)?.token).toBe(TOKEN);
    expect(parseToken(`${TOKEN} bor`)?.token).toBe(TOKEN);
    expect(parseToken(`${TOKEN.slice(0, 40)}\n${TOKEN.slice(40)}\nStore this token`)?.token).toBe(TOKEN);
  });
  it('URL xostlari', () => {
    expect(allowedAuthUrl('https://claude.ai/x')).toBe(true);
    expect(allowedAuthUrl('https://console.anthropic.com/x')).toBe(true);
    expect(allowedAuthUrl('https://evil.com/claude.ai')).toBe(false);
    expect(allowedAuthUrl('https://claude.ai.evil.com/')).toBe(false);
    expect(allowedAuthUrl('http://claude.ai/')).toBe(false);
  });
  it('soxta claude: token tahlil, setSecret aniq token bilan, hodisalarda token yo\'q', async () => {
    const f = fake(printTok);
    const calls: { args: string[]; input?: string }[] = [];
    const gh: GhRunner = async (args, o) => { calls.push({ args, input: o?.input }); return { ok: true, stdout: args[0] === 'secret' && args[1] === 'list' ? 'CLAUDE_CODE_OAUTH_TOKEN\n' : '', stderr: '' }; };
    const cloud = new Cloud({ gh });
    const events: ConnectState[] = []; const opened: string[] = [];
    const logs: string[] = []; const origLog = console.log; console.log = (...a) => { logs.push(a.join(' ')); };
    let r;
    try {
      r = await connectClaude({
        launcher: () => ({ cmd: f, args: [] }), idleMs: 100, timeoutMs: 10000,
        setSecret: (t) => cloud.setSecret('ali/app', t),
        verify: async () => (await cloud.info('/nonexistent', 'https://github.com/ali/app.git')).secret === true,
        emit: (s) => events.push(s), openUrl: (u) => { opened.push(u); },
      }).done;
    } finally { console.log = origLog; }
    expect(r).toEqual({ ok: true });
    const set = calls.find((c) => c.args[0] === 'secret' && c.args[1] === 'set')!;
    expect(set.input).toBe(TOKEN);
    expect(set.args.join(' ')).not.toContain('sk-ant');
    expect(opened).toEqual(['https://claude.ai/oauth/authorize?code=true&client_id=abc&redirect_uri=https%3A%2F%2Fconsole.anthropic.com%2Foauth%2Fcode%2Fcallback&state=xyz']);
    expect(events.map((e) => e.phase)).toEqual(['start', 'browser', 'got', 'writing', 'done']);
    const dump = JSON.stringify(events) + logs.join('\n');
    expect(dump).not.toMatch(/sk-ant|AbCdEf/);
  });
  it('kod so\'ralsa: holat "code", kod stdin ga yoziladi', async () => {
    const f = fake(`printf 'Paste code here if prompted > '\nc=$(dd bs=1 count=7 2>/dev/null)\nprintf '%s\\n' "$c" | sed 's/^/sk-ant-oat01-/'\nprintf '\\nbye\\n'`);
    const events: ConnectState[] = []; let got = '';
    const h = connectClaude({ launcher: () => ({ cmd: f, args: [] }), idleMs: 100, setSecret: async (t) => { got = t; return { ok: true }; }, verify: async () => true, emit: (s) => { events.push(s); if (s.phase === 'code') h.submitCode('CODE123'); }, openUrl: () => {} });
    expect((await h.done).ok).toBe(true);
    expect(got).toBe('sk-ant-oat01-CODE123');
    expect(events.some((e) => e.phase === 'code')).toBe(true);
  });
  it('bekor qilish jarayonni o\'ldiradi; launcher yo\'q -> unsupported', async () => {
    const f = fake('sleep 30');
    const h = connectClaude({ launcher: () => ({ cmd: f, args: [] }), setSecret: async () => ({ ok: true }), verify: async () => true, emit: () => {}, openUrl: () => {} });
    setTimeout(() => h.cancel(), 100);
    expect(await h.done).toMatchObject({ ok: false, cancelled: true });
    const u = connectClaude({ launcher: () => null, setSecret: async () => ({ ok: true }), verify: async () => true, emit: () => {}, openUrl: () => {} });
    expect(await u.done).toMatchObject({ unsupported: true });
  });
});

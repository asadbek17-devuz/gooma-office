import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Cloud, DEPLOY_DENY, buildWorkflow, slugFromRemote, workflowPath, writeWorkflow, type GhRunner } from './cloud.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'gooma-cloud-'));

describe('bulut workflow', () => {
  it('egasi qo\'riqchisi, label, secret, model, timeout, concurrency', () => {
    const y = buildWorkflow();
    expect(y).toContain("github.actor == github.repository_owner");
    expect(y).toContain("github.event.comment.author_association == 'OWNER'");
    expect(y).toContain("github.event.label.name == 'gooma'");
    expect(y).toContain('label_trigger: gooma');
    expect(y).toContain('secrets.CLAUDE_CODE_OAUTH_TOKEN');
    expect(y).toContain('anthropics/claude-code-action@v1');
    expect(y).toContain('--model claude-sonnet-5-5');
    expect(y).toContain('timeout-minutes: 60');
    expect(y).toContain('fetch-depth: 1'); expect(y).toContain('--max-turns 30'); expect(y).toContain('--allowedTools'); expect(y).toContain('cache: pnpm'); expect(y).toContain('Qisqa va aniq');
    expect(y).toMatch(/concurrency:\n\s+group: gooma-cloud-\$\{\{ github.event.issue.number \}\}/);
    expect(y).toMatch(/contents: write[\s\S]*pull-requests: write[\s\S]*issues: write/);
    expect(y).toContain('LOYIHA.md'); expect(y).toContain('ARXITEKTURA.md');
    for (const d of DEPLOY_DENY) expect(y).toContain(d);
    expect(y).not.toMatch(/\t/);
  });
  it('model sozlamasi; xavfli model nomi e\'tiborsiz', () => {
    expect(buildWorkflow({ model: 'claude-opus-5' })).toContain('--model claude-opus-5');
    expect(buildWorkflow({ model: 'x; rm -rf /' })).toContain('--model claude-sonnet-5-5');
  });
  it('yozish idempotent', async () => {
    const p = tmp();
    expect((await writeWorkflow(p)).changed).toBe(true);
    expect(readFileSync(workflowPath(p), 'utf8')).toBe(buildWorkflow());
    expect((await writeWorkflow(p)).changed).toBe(false);
    expect((await writeWorkflow(p, { model: 'claude-opus-5' })).changed).toBe(true);
  });
  it('repo nomi remote dan', () => {
    expect(slugFromRemote('git@github.com:ali/app.git')).toBe('ali/app');
    expect(slugFromRemote('https://github.com/ali/app')).toBe('ali/app');
    expect(slugFromRemote(undefined)).toBeUndefined();
  });
});

describe('Cloud (gh mock)', () => {
  const rec = () => { const calls: { args: string[]; input?: string }[] = []; const gh: GhRunner = async (args, o) => { calls.push({ args, input: o?.input }); return { ok: true, stdout: '[]', stderr: '' }; }; return { calls, gh }; };
  it('secret stdin orqali, argvda yo\'q', async () => {
    const { calls, gh } = rec(); const c = new Cloud({ gh });
    const tok = 'sk-ant-oat01-' + 'a'.repeat(40);
    expect((await c.setSecret('ali/app', tok)).ok).toBe(true);
    expect(calls[0].args).toEqual(['secret', 'set', 'CLAUDE_CODE_OAUTH_TOKEN', '--repo', 'ali/app']);
    expect(calls[0].input).toBe(tok);
    expect(JSON.stringify(calls[0].args)).not.toContain(tok);
    expect((await c.setSecret('ali/app', 'qisqa')).ok).toBe(false);
  });
  it('xato matnida token yashiriladi', async () => {
    const tok = 'sk-ant-oat01-' + 'b'.repeat(40);
    const c = new Cloud({ gh: async () => ({ ok: false, stdout: '', stderr: `bad ${tok}` }) });
    const r = await c.setSecret('ali/app', tok);
    expect(r.ok).toBe(false); expect(r.error).not.toContain(tok);
  });
  it('merge squash, comment @claude, createTask label', async () => {
    const { calls, gh } = rec(); const c = new Cloud({ gh });
    await c.merge('a/b', 7); await c.comment('a/b', 3, 'tuzat'); await c.createTask('a/b', 'T', 'B');
    expect(calls[0].args).toContain('repos/a/b/pulls/7/merge'); expect(JSON.parse(calls[0].input!)).toEqual({ merge_method: 'squash' });
    expect(JSON.parse(calls[1].input!).body).toBe('@claude tuzat');
    expect(JSON.parse(calls[2].input!)).toMatchObject({ title: 'T', labels: ['gooma'] });
  });
});

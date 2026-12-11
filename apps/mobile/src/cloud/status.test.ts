import { describe, expect, it } from 'vitest';
import { deriveStatus, type GhIssue, type GhPull, type GhRun } from '@gooma/shared';

const iso = (m: number) => new Date(Date.UTC(2026, 0, 1, 10, m)).toISOString();
const issue = (number: number, m: number, extra: Partial<GhIssue> = {}): GhIssue => ({ number, title: 't', state: 'open', created_at: iso(m), updated_at: iso(m), html_url: '', labels: [{ name: 'gooma' }], ...extra });
const run = (id: number, m: number, o: Partial<GhRun> = {}): GhRun => ({ id, status: 'completed', conclusion: 'success', created_at: iso(m), html_url: '', event: 'issues', display_title: 'README.md yarat', name: 'Gooma Bulut', ...o });
const pr = (number: number, o: Partial<GhPull> = {}): GhPull => ({ number, title: 'p', state: 'open', html_url: '', head: { ref: 'main' }, ...o });

describe('deriveStatus', () => {
  it('run-name yo\'q, PR "Closes #1" bilan ochiq: PR tayyor', () => {
    const i = issue(1, 0);
    expect(deriveStatus(i, [run(1, 1)], [pr(2, { body: 'Closes #1 (gooma)' })], [i]).status).toBe('ready');
  });
  it('PR branch claude/issue-1-... orqali bog\'lanadi', () => {
    expect(deriveStatus(issue(1, 0), [], [pr(2, { head: { ref: 'claude/issue-1-readme' } })]).status).toBe('ready');
  });
  it('PR merged: Bajarildi', () => {
    expect(deriveStatus(issue(1, 0), [], [pr(2, { body: 'Fixes #1', state: 'closed', merged_at: iso(9) })]).status).toBe('merged');
  });
  it('run issue ga event=issues va vaqt bo\'yicha bog\'lanadi; boshqa issue runi aralashmaydi', () => {
    const a = issue(1, 0), b = issue(2, 10);
    expect(deriveStatus(a, [run(1, 1, { status: 'in_progress', conclusion: null })], [], [a, b]).status).toBe('running');
    expect(deriveStatus(a, [run(2, 11, { status: 'in_progress', conclusion: null })], [], [a, b]).status).toBe('sent');
    expect(deriveStatus(b, [run(2, 11, { status: 'queued', conclusion: null })], [], [a, b]).status).toBe('queued');
  });
  it('xato run sabab bilan; muvaffaqiyatli run PRsiz: Yuborildi; run yo\'q: Yuborildi', () => {
    const i = issue(1, 0);
    const e = deriveStatus(i, [run(1, 1, { conclusion: 'failure' })], []); expect(e.status).toBe('error'); expect(e.reason).toMatch(/failure/);
    expect(deriveStatus(i, [run(1, 1)], []).status).toBe('sent');
    expect(deriveStatus(i, [], []).status).toBe('sent');
  });
  it('yopilgan issue', () => { expect(deriveStatus(issue(1, 0, { state: 'closed' }), [], []).status).toBe('closed'); });
});

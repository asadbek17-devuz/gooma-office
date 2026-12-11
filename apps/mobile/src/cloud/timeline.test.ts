import { describe, it, expect } from 'vitest';
import { buildTimeline, pollInterval } from './timeline';

describe('timeline', () => {
  it('poll oralig‘i', () => {
    expect(pollInterval('running', false)).toBe(5000);
    expect(pollInterval('queued', false)).toBe(5000);
    expect(pollInterval('ready', false)).toBe(30000);
    expect(pollInterval(undefined, false)).toBe(30000);
    expect(pollInterval('running', true)).toBeNull();
  });
  it('bosqichlar va taxmin', () => {
    const now = Date.parse('2026-01-01T10:10:00Z');
    const q = buildTimeline({ status: 'queued', createdAt: '2026-01-01T10:08:00Z' }, now);
    expect(q.steps.map((s) => s.state)).toEqual(['done', 'active', 'pending', 'pending']);
    const r = buildTimeline({ status: 'running', createdAt: '2026-01-01T10:05:00Z', run: { status: 'in_progress', conclusion: null, created_at: '2026-01-01T10:06:00Z' } }, now);
    expect(r.steps[2].label).toBe('Ishlayapti (4 daq)'); expect(r.steps[2].state).toBe('active'); expect(r.elapsedMin).toBe(5); expect(r.estimate).toContain('2 daq');
    const d = buildTimeline({ status: 'ready', createdAt: '2026-01-01T10:00:00Z', run: { status: 'completed', conclusion: 'success', created_at: '2026-01-01T10:01:00Z', updated_at: '2026-01-01T10:05:00Z' }, pull: { html_url: 'u', number: 3 } }, now);
    expect(d.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done']); expect(d.steps[3].url).toBe('u'); expect(d.estimate).toBeUndefined();
    expect(buildTimeline({ status: 'error', createdAt: '2026-01-01T10:00:00Z', run: { status: 'completed', conclusion: 'failure', created_at: '2026-01-01T10:01:00Z' } }, now).steps[2].state).toBe('error');
  });
});

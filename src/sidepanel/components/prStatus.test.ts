import { describe, expect, it } from 'vitest';
import type { CheckSummary } from '../../lib/model';
import { fakeChrome } from '../../test/chrome';
import { buildPullRequest } from '../../test/panel';
import { ciStatus, describePullRequest, pullRequestStatuses } from './prStatus';

const NOW = Date.parse('2026-10-06T12:00:00.000Z');
const checks = (overrides: Partial<CheckSummary>): CheckSummary => ({
  state: 'none',
  total: 0,
  passed: 0,
  failed: 0,
  pending: 0,
  neutral: 0,
  ...overrides,
});

describe('ciStatus', () => {
  it('is neutral, not red, when only optional checks fail', () => {
    const failing = checks({ state: 'failure', total: 2, failed: 1, passed: 1 });
    expect(ciStatus(failing, false)).toMatchObject({
      tone: 'neutral',
      label: '1 failing',
      detail: 'Only optional checks failing: 1 failed, 1 passed (2 checks)',
    });
    expect(ciStatus(failing)?.tone).toBe('danger');
  });

  it.each([
    [
      checks({ state: 'failure', total: 8, failed: 2, pending: 1, passed: 5 }),
      { tone: 'danger', icon: 'x', label: '2 failing' },
      'Checks failing: 2 failed, 1 pending, 5 passed (8 checks)',
    ],
    [
      checks({ state: 'pending', total: 3, pending: 2, passed: 1 }),
      { tone: 'attention', icon: 'dot', label: '2 pending' },
      'Checks running: 2 pending, 1 passed (3 checks)',
    ],
    [
      checks({ state: 'success', total: 4, passed: 3, neutral: 1 }),
      { tone: 'success', icon: 'check', label: '3 passed' },
      'Checks passed: 3 passed, 1 skipped (4 checks)',
    ],
    [
      checks({ state: 'success', total: 1, neutral: 1 }),
      { tone: 'success', icon: 'check', label: 'Passed' },
      'Checks passed: 1 skipped (1 check)',
    ],
  ])('summarizes %o', (summary, expected, detail) => {
    expect(ciStatus(summary)).toEqual({ id: 'ci', ...expected, detail });
  });

  it('says nothing when there are no checks', () => {
    expect(ciStatus(checks({}))).toBeNull();
  });
});

describe('pullRequestStatuses', () => {
  const labels = (pr: Parameters<typeof pullRequestStatuses>[0]) =>
    pullRequestStatuses(pr).map((status) => status.label);

  it('has no chips for a plain PR that is not ready', () => {
    expect(labels(buildPullRequest({ mergeable: 'unknown' }))).toEqual([]);
  });

  it('lists draft, CI, review and conflicts in reading order', () => {
    const pr = buildPullRequest({
      isDraft: true,
      checks: checks({ state: 'failure', total: 2, failed: 1, passed: 1 }),
      reviewDecision: 'changes_requested',
      mergeable: 'conflicting',
      mergeStateStatus: 'dirty',
    });
    expect(pullRequestStatuses(pr)).toMatchObject([
      { id: 'draft', tone: 'neutral', label: 'Draft' },
      { id: 'ci', tone: 'danger', label: '1 failing' },
      { id: 'review', tone: 'danger', icon: 'diff', label: 'Changes requested' },
      { id: 'merge', tone: 'warning', icon: 'alert', label: 'Conflicts' },
    ]);
  });

  it('shows an optional failure on a ready PR as neutral beside Ready to merge', () => {
    const pr = buildPullRequest({
      checks: checks({ state: 'failure', total: 2, failed: 1, passed: 1 }),
      reviewDecision: 'approved',
      mergeStateStatus: 'unstable',
    });
    expect(pullRequestStatuses(pr)).toMatchObject([
      { id: 'ci', tone: 'neutral', label: '1 failing' },
      { id: 'merge', tone: 'success', label: 'Ready to merge', detail: 'Ready to merge' },
    ]);
  });

  it('says who merges a ready PR the viewer may not merge', () => {
    const pr = buildPullRequest({
      reviewDecision: 'approved',
      mergeStateStatus: 'clean',
      viewerCanMerge: false,
    });
    expect(pullRequestStatuses(pr)).toMatchObject([
      {
        id: 'merge',
        label: 'Ready to merge',
        detail: 'Ready to merge; someone with write access has to merge it',
      },
    ]);
  });

  it('asks for a review unless the PR is a draft', () => {
    const pr = buildPullRequest({ reviewDecision: 'review_required' });
    expect(labels(pr)).toEqual(['Review required']);
    expect(labels({ ...pr, isDraft: true })).toEqual(['Draft']);
  });

  it("turns the chip of the problem into the action when it is the viewer's move: one chip per problem", () => {
    const since = '2026-10-06T11:00:00.000Z';
    const now = Date.parse('2026-10-06T12:00:00.000Z');
    const failing = buildPullRequest({
      checks: { state: 'failure', total: 2, passed: 1, failed: 1, pending: 0, neutral: 0 },
    });
    const fix = pullRequestStatuses(failing, { owner: 'you', reason: 'ci_failed', since }, now);
    expect(fix.map(({ id, tone, icon, label }) => ({ id, tone, icon, label }))).toEqual([
      { id: 'ci', tone: 'danger', icon: 'bell', label: 'Fix CI · 1 failing' },
    ]);
    expect(fix[0]?.detail).toMatch(/^Your turn: Fix CI, since 1 h ago\. Checks failing/);

    const asked = buildPullRequest({ reviewDecision: 'review_required' });
    const review = pullRequestStatuses(
      asked,
      { owner: 'you', reason: 'review_requested', since },
      now,
    );
    expect(review.map(({ tone, label }) => [tone, label])).toEqual([['accent', 'Review']]);
    expect(review[0]?.detail).toMatch(/^Your turn: Review, since 1 h ago\./);
    // The request's own time unknown: the tooltip says what the time is instead.
    const estimated = { owner: 'you', reason: 'review_requested', since, estimated: true } as const;
    expect(pullRequestStatuses(asked, estimated, now)[0]?.detail).toMatch(
      /^Your turn: Review; asked at an unknown time, last push 1 h ago\./,
    );
    // Asked while another reviewer asked for changes or approved: the move comes first, in accent,
    // and the other reviewer's decision stays a fact of its own.
    for (const reason of ['review_requested', 're_review'] as const) {
      const again = pullRequestStatuses(
        { ...asked, reviewDecision: 'changes_requested' },
        { owner: 'you', reason, since },
        now,
      );
      expect(again.map(({ id, tone, label }) => [id, tone, label])).toEqual([
        ['turn', 'accent', reason === 're_review' ? 'Review again' : 'Review'],
        ['review', 'danger', 'Changes requested'],
      ]);
    }
    const approved = pullRequestStatuses(
      { ...asked, reviewDecision: 'approved' },
      { owner: 'you', reason: 'review_requested', since },
      now,
    );
    expect(approved.map(({ id, tone, label }) => [id, tone, label])).toEqual([
      ['turn', 'accent', 'Review'],
      ['review', 'success', 'Approved'],
    ]);

    const feedback = pullRequestStatuses(failing, { owner: 'you', reason: 'feedback', since }, now);
    expect(feedback.map(({ id, label }) => [id, label])).toEqual([
      ['turn', 'Answer feedback'],
      ['ci', '1 failing'],
    ]);
    // Only the move is drawn as a chip; the other facts are plain.
    expect(feedback.map(({ turn }) => turn === true)).toEqual([true, false]);
    expect(
      pullRequestStatuses(asked, { owner: 'them', reason: 'waiting_on_author', since }, now),
    ).toHaveLength(1);
  });

  it('says a branch to update with the update action’s words, and a queued PR as queued', () => {
    const since = '2026-10-06T11:00:00.000Z';
    const behind = buildPullRequest({ reviewDecision: 'approved', mergeStateStatus: 'behind' });
    const update = pullRequestStatuses(behind, { owner: 'you', reason: 'update_branch', since });
    expect(update.map(({ id, label }) => [id, label])).toEqual([
      ['turn', 'Update branch'],
      ['review', 'Approved'],
    ]);
    const queued = buildPullRequest({
      reviewDecision: 'approved',
      mergeStateStatus: 'clean',
      inMergeQueue: true,
    });
    expect(labels(queued)).toEqual(['In merge queue']);
  });

  it('joins the turn and the fact as sentences of the language', () => {
    const since = '2026-10-06T11:00:00.000Z';
    const conflicting = buildPullRequest({ mergeable: 'conflicting' });
    fakeChrome().__state.locale = 'ja';
    const [chip] = pullRequestStatuses(conflicting, { owner: 'you', reason: 'conflicts', since });
    expect(chip?.detail).toContain('。');
  });

  it('folds "approved" and passing checks into "ready to merge", and keeps them when something blocks the merge', () => {
    const passing = checks({ state: 'success', total: 2, passed: 2 });
    const ready = buildPullRequest({
      reviewDecision: 'approved',
      checks: passing,
      mergeStateStatus: 'clean',
    });
    expect(labels(ready)).toEqual(['Ready to merge']);
    expect(labels({ ...ready, reviewDecision: 'none' })).toEqual(['Ready to merge']);
    // Optional checks failing: the merge goes ahead, and the failure is news worth a chip.
    const optional = checks({ state: 'failure', total: 2, failed: 1, passed: 1 });
    expect(labels({ ...ready, checks: optional, mergeStateStatus: 'unstable' })).toEqual([
      '1 failing',
      'Ready to merge',
    ]);

    const waiting = {
      ...ready,
      checks: checks({ state: 'pending', total: 2, pending: 1, passed: 1 }),
    };
    expect(labels({ ...waiting, mergeStateStatus: 'blocked' })).toEqual(['1 pending', 'Approved']);
  });

  it('shows conflicts instead of ready to merge', () => {
    const pr = buildPullRequest({ mergeable: 'conflicting', mergeStateStatus: 'clean' });
    expect(labels(pr)).toEqual(['Conflicts']);
  });
});

describe('describePullRequest', () => {
  it('names every fact the card shows', () => {
    const pr = buildPullRequest({
      number: 42,
      title: 'Fix the flaky test',
      author: { login: 'bob', avatarUrl: '', isBot: false },
      checks: checks({ state: 'failure', total: 3, failed: 1, passed: 2 }),
      unresolvedThreads: 2,
      commentCount: 1,
      labels: [
        { name: 'bug', color: 'd73a4a' },
        { name: 'ui', color: 'ffffff' },
      ],
      updatedAt: '2026-10-06T11:55:00.000Z',
      createdAt: '2026-10-03T12:00:00.000Z',
    });
    expect(describePullRequest(pr, pullRequestStatuses(pr), true, NOW)).toBe(
      'acme/widgets#42, by bob. Checks failing: 1 failed, 2 passed (3 checks). ' +
        '2 unresolved conversations. 1 comment. Labels: bug, ui. Updated 5 min ago. Opened 3 d ago. Unseen changes',
    );
  });

  it('leaves out what is absent', () => {
    const pr = buildPullRequest({ author: null });
    expect(describePullRequest(pr, [], false, NOW)).toBe(
      'acme/widgets#1. Updated 2 h ago. Opened 5 d ago',
    );
  });
});

describe('auto-merge', () => {
  it('says auto-merge is on, with the method and who turned it on, after conflicts', () => {
    const on = buildPullRequest({ autoMerge: { method: 'squash', enabledBy: 'alice' } });
    expect(pullRequestStatuses(on).find((s) => s.id === 'merge')).toMatchObject({
      label: 'Auto-merge',
      detail: 'Auto-merge on (squash), by alice',
    });
    const conflicting = { ...on, mergeable: 'conflicting' as const };
    expect(pullRequestStatuses(conflicting).find((s) => s.id === 'merge')?.label).toBe('Conflicts');
    const anonymous = buildPullRequest({ autoMerge: { method: 'merge', enabledBy: null } });
    expect(pullRequestStatuses(anonymous).find((s) => s.id === 'merge')?.detail).toBe(
      'Auto-merge on (merge commit)',
    );
  });
});

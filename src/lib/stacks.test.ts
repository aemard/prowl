import { describe, expect, it } from 'vitest';
import { buildPullRequest } from '../test/panel';
import type { PullRequest } from './model';
import { listItems, stackFact, stackMembers, stackState, stackSummary } from './stacks';

const member = (position: number, overrides: Partial<PullRequest> = {}) =>
  buildPullRequest({
    number: 100 + position,
    stack: { id: 'S7', number: 7, size: 4, position, base: 'main' },
    ...overrides,
  });
const ready = { mergeStateStatus: 'clean', reviewDecision: 'approved' } as const;
const failing = {
  state: 'failure',
  total: 1,
  passed: 0,
  failed: 1,
  pending: 0,
  neutral: 0,
} as const;
const pending = { ...failing, state: 'pending', failed: 0, pending: 1 } as const;

describe('listItems', () => {
  it('groups the members of a GitHub stack where the first one appears, bottom first', () => {
    const lone = buildPullRequest({ number: 1 });
    const chained = buildPullRequest({ number: 2, baseRefName: 'feature-1' });
    const items = listItems([member(3), lone, member(1), chained, member(2)]);
    expect(
      items.map((item) =>
        item.kind === 'pr' ? item.pr.number : item.members.map((m) => m.number),
      ),
    ).toEqual([[101, 102, 103], 1, 2]);
  });

  it.each([
    ['merged', [101, [102, 103]]],
    ['closed', [101, [102, 103]]],
  ] as const)('lists a %s member as a plain card, the open ones as the stack', (state, shape) => {
    const items = listItems([member(1, { state }), member(2), member(3)]);
    expect(
      items.map((item) =>
        item.kind === 'pr' ? item.pr.number : item.members.map((m) => m.number),
      ),
    ).toEqual(shape);
  });

  it('lists a search of merged PRs as plain cards, no stack left to show', () => {
    const items = listItems([member(1, { state: 'merged' }), member(2, { state: 'merged' })]);
    expect(items.map(({ kind }) => kind)).toEqual(['pr', 'pr']);
  });
});

describe('stackSummary', () => {
  it('counts each state and finds the ready run from the bottom', () => {
    const members = [
      member(1, ready),
      member(2, ready),
      member(3, { checks: failing }),
      member(4, { ...ready }),
    ];
    expect(stackSummary(members)).toEqual({
      counts: { ready: 3, checks_failing: 1 },
      mergeable: members.slice(0, 2),
      total: 4,
    });
  });

  it('leaves out a member that just merged and runs from the lowest open position', () => {
    const stack = { id: 'S7', number: 7, size: 4, base: 'main', open: 3, bottom: 2 };
    const merged = member(1, { ...ready, state: 'merged', stack: { ...stack, position: 1 } });
    const second = member(2, { ...ready, stack: { ...stack, position: 2 } });
    const third = member(3, { ...ready, stack: { ...stack, position: 3 } });
    const members = stackMembers([third, merged, second], 'S7');
    expect(members).toEqual([second, third]);
    expect(stackSummary(members)).toMatchObject({ mergeable: [second, third], total: 3 });
  });

  it('merges nothing when GitHub says a lower open member is not in the list', () => {
    const stack = { id: 'S7', number: 7, size: 4, base: 'main', open: 4, bottom: 1 };
    expect(stackSummary([member(2, { ...ready, stack: { ...stack, position: 2 } })])).toEqual({
      counts: { ready: 1 },
      mergeable: [],
      total: 4,
    });
  });

  it('merges nothing when the bottom is missing from the list', () => {
    expect(stackSummary([member(2, ready)]).mergeable).toEqual([]);
  });

  it.each([
    [{ isDraft: true, checks: failing }, 'draft', 'draft'],
    [ready, 'ready', 'ready'],
    [{ checks: failing, reviewDecision: 'changes_requested' }, 'checks_failing', 'blocked'],
    [
      { reviewDecision: 'changes_requested', mergeable: 'conflicting' },
      'changes_requested',
      'blocked',
    ],
    [{ mergeable: 'conflicting' }, 'conflicts', 'blocked'],
    [{ checks: pending, reviewDecision: 'review_required' }, 'checks_pending', 'progress'],
    [{ reviewDecision: 'review_required' }, 'review_required', 'progress'],
    [{}, 'not_ready', 'progress'],
  ] as const)(
    'names the one fact of %j, the most pressing (%s), colored %s',
    (overrides, fact, state) => {
      expect(stackFact(member(1, overrides))).toBe(fact);
      expect(stackState(member(1, overrides))).toBe(state);
    },
  );

  it('tells drafts, conflicts, changes requested and work in progress apart', () => {
    expect(stackState(member(1, { isDraft: true }))).toBe('draft');
    expect(stackState(member(1, { mergeable: 'conflicting' }))).toBe('blocked');
    expect(stackState(member(1, { reviewDecision: 'changes_requested' }))).toBe('blocked');
    expect(stackState(member(1))).toBe('progress');
  });

  it.each([
    // Only optional checks fail: GitHub lets it merge.
    [{ ...ready, mergeStateStatus: 'unstable', checks: failing }, 'ready'],
    [
      { reviewDecision: 'review_required', mergeStateStatus: 'unstable', checks: failing },
      'progress',
    ],
    [{ ...ready, mergeStateStatus: 'blocked', checks: failing }, 'blocked'],
    [{ ...ready, mergeStateStatus: 'unknown', checks: failing }, 'blocked'],
  ] as const)('reads failing checks by GitHub’s verdict: %j is %s', (overrides, state) => {
    expect(stackState(member(1, overrides))).toBe(state);
  });
});

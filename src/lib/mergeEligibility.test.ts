import { describe, expect, it } from 'vitest';
import { pr, ready } from './diff/diffSnapshots.test-support';
import { isReadyToMerge, mergeabilityPending, mergeFactsKnown } from './mergeEligibility';

describe('isReadyToMerge', () => {
  it.each(['blocked', 'behind', 'dirty', 'draft', 'unknown'] as const)(
    'never overrides GitHub %s with passing local facts',
    (mergeStateStatus) => {
      expect(isReadyToMerge(pr({ ...ready(), mergeStateStatus }))).toBe(false);
    },
  );
  it.each(['clean', 'unstable', 'has_hooks'] as const)('accepts GitHub %s', (mergeStateStatus) => {
    expect(isReadyToMerge(pr(ready({ mergeStateStatus })))).toBe(true);
    expect(isReadyToMerge(pr(ready({ mergeStateStatus, reviewDecision: 'none' })))).toBe(true);
  });
  it.each([
    { reviewDecision: 'unknown' },
    { reviewDecision: 'review_required' },
    { reviewDecision: 'changes_requested' },
    { mergeable: 'conflicting' },
    { mergeable: 'unknown' },
    { isDraft: true },
  ] as const)('is false for %j even when GitHub says clean', (overrides) => {
    expect(isReadyToMerge(pr(ready(overrides)))).toBe(false);
  });

  it('is false once the PR is merged or closed', () => {
    expect(isReadyToMerge(pr(ready()))).toBe(true);
    expect(isReadyToMerge(pr(ready({ state: 'merged' })))).toBe(false);
    expect(isReadyToMerge(pr(ready({ state: 'closed' })))).toBe(false);
  });
});

describe('merge facts', () => {
  it('are known only once all three were read, the review decision included', () => {
    expect(mergeFactsKnown(pr(ready()))).toBe(true);
    for (const unread of [{ mergeable: 'unknown' }, { mergeStateStatus: 'unknown' }] as const)
      expect(mergeFactsKnown(pr(ready(unread)))).toBe(false);
    expect(mergeFactsKnown(pr(ready({ reviewDecision: 'unknown' })))).toBe(false);
  });

  it('are pending while GitHub computes mergeability, not over an unreadable review decision', () => {
    expect(mergeabilityPending(pr(ready({ mergeable: 'unknown' })))).toBe(true);
    expect(mergeabilityPending(pr(ready({ mergeStateStatus: 'unknown' })))).toBe(true);
    // Unknown but not pending: a read settles it as unknown instead of keeping an older decision.
    expect(mergeabilityPending(pr(ready({ reviewDecision: 'unknown' })))).toBe(false);
  });
});

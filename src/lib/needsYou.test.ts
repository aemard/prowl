import { describe, expect, it } from 'vitest';
import { buildPullRequest, buildSnapshotOf } from '../test/panel';
import type { PullRequest, Review } from './model';
import { needsYou, needsYouIds } from './needsYou';

const ME = 'octocat';
const by = (login: string) => ({ login, avatarUrl: '', isBot: false });
const mine = (overrides: Partial<PullRequest> = {}) =>
  buildPullRequest({ author: by('OctoCat'), ...overrides });
const theirs = (overrides: Partial<PullRequest> = {}) =>
  buildPullRequest({ author: by('hubot'), ...overrides });
const review = (author: string, state: Review['state']): Review => ({
  id: `${author}:${state}`,
  author,
  state,
  isBot: false,
  submittedAt: '2026-10-01T00:00:00Z',
});
const failure = {
  state: 'failure',
  total: 1,
  passed: 0,
  failed: 1,
  pending: 0,
  neutral: 0,
} as const;
const ready = {
  reviewDecision: 'approved',
  mergeable: 'mergeable',
  mergeStateStatus: 'clean',
  viewerCanMerge: true,
} as const;

describe('needsYou', () => {
  it.each<[string, PullRequest, string[]]>([
    ['a review asked of you', theirs({ requestedReviewers: ['OCTOCAT'] }), ['review_requested']],
    ['a review asked of someone else', theirs({ requestedReviewers: ['alice'] }), []],
    ['someone else’s broken PR', theirs({ checks: failure, mergeable: 'conflicting' }), []],
    ['a PR by a deleted account', buildPullRequest({ author: null }), []],
    ['your failing checks', mine({ checks: failure }), ['ci_failed']],
    [
      'optional checks failing',
      mine({ checks: failure, mergeStateStatus: 'unstable', viewerCanMerge: false }),
      [],
    ],
    ['your conflicts', mine({ mergeable: 'conflicting' }), ['conflicts']],
    ['yours to merge', mine(ready), ['ready_to_merge']],
    ['ready, someone else merges it', mine({ ...ready, viewerCanMerge: false }), []],
    ['ready, the queue merges it', mine({ ...ready, inMergeQueue: true }), []],
    ['a draft', mine({ checks: failure, isDraft: true }), []],
    ['a merged PR', mine({ checks: failure, state: 'merged' }), []],
  ])('%s', (_name, pr, expected) => {
    expect(needsYou(pr, ME)).toEqual(expected);
  });

  it('counts requested changes until every reviewer who asked is asked again', () => {
    const changes = [review('alice', 'changes_requested'), review('bob', 'changes_requested')];
    // GitHub decides nothing without a review requirement: the review alone says it.
    const pr = mine({ reviewDecision: 'none', reviews: changes });
    expect(needsYou(pr, ME)).toEqual(['changes_requested']);
    expect(needsYou({ ...pr, requestedReviewers: ['Alice'] }, ME)).toEqual(['changes_requested']);
    expect(needsYou({ ...pr, requestedReviewers: ['Alice', 'bob'] }, ME)).toEqual([]);
    // A push alone does not answer: GitHub still blocks on the review.
    expect(needsYou({ ...pr, lastCommitAt: '2026-10-09T00:00:00Z' }, ME)).toHaveLength(1);
    // The reviews not among those read: GitHub's decision says it.
    expect(needsYou(mine({ reviewDecision: 'changes_requested', reviews: [] }), ME)).toHaveLength(
      1,
    );
  });

  it('takes GitHub’s word over a review it does not count', () => {
    const pr = mine({ ...ready, reviews: [review('drive-by', 'changes_requested')] });
    expect(needsYou(pr, ME)).toEqual(['ready_to_merge']);
  });

  it('lists the PRs of a snapshot that need the viewer', () => {
    const [a, b] = [mine({ number: 1, checks: failure }), mine({ number: 2 })];
    expect([...needsYouIds(buildSnapshotOf({ authored: [a, b] }))]).toEqual([a.id]);
  });
});

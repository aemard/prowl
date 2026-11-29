import { describe, expect, it } from 'vitest';
import type { PullRequest, Snapshot } from '../model';
import { diffSnapshots } from './diffSnapshots';
import {
  base,
  COMMENTED,
  ci,
  comments,
  pr,
  REVIEWED,
  ready,
  review,
  reviews,
  snapshot,
  VIEWER,
  YESTERDAY,
} from './diffSnapshots.test-support';

const PUSHED = YESTERDAY;
const types = (prev: Snapshot, next: Snapshot) =>
  diffSnapshots(prev, next, VIEWER).map(({ type, reason }) => (reason ? [type, reason] : [type]));
const turns = (before: Partial<PullRequest>, after: Partial<PullRequest>) =>
  diffSnapshots(snapshot([pr(before)]), snapshot([pr(after)]), VIEWER).map(({ type, reason }) =>
    reason ? [type, reason] : [type],
  );

/** Someone else's PR, so the viewer reviews it. */
const theirs = (overrides: Partial<PullRequest> = {}): Partial<PullRequest> => ({
  author: { login: 'hubot', avatarUrl: '', isBot: false },
  lastCommitAt: PUSHED,
  ...overrides,
});

describe('diffSnapshots turn events beside the events that tell them', () => {
  it('gives the turn of a teammate’s question with the comment', () => {
    const before = { lastCommitAt: PUSHED, ...comments(0) };
    const after = { lastCommitAt: PUSHED, ...comments(1, 'monalisa', COMMENTED) };
    expect(turns(before, after)).toEqual([['comment_new'], ['your_turn', 'feedback']]);
  });

  it('gives the turn of failing checks with the failure', () => {
    expect(turns(ci('success'), ci('failure'))).toEqual([
      ['ci_failed'],
      ['your_turn', 'ci_failed'],
    ]);
  });

  it('gives a review asked of the viewer with a stranger’s review', () => {
    const after = theirs({
      requestedReviewers: [VIEWER],
      ...reviews(review('monalisa', 'commented', REVIEWED)),
    });
    expect(turns(theirs(), after)).toEqual([['review_requested'], ['review_new']]);
  });

  it('keeps the ids of a repeated poll', () => {
    const prev = snapshot([pr(ci('success'))]);
    const next = snapshot([pr(ci('failure'))]);
    const ids = diffSnapshots(prev, next, VIEWER).map(({ id }) => id);
    expect(diffSnapshots(structuredClone(prev), structuredClone(next), VIEWER)).toEqual(
      diffSnapshots(prev, next, VIEWER),
    );
    expect(ids).toHaveLength(2);
  });
});

describe('diffSnapshots on merge facts read for the first time', () => {
  const unknown = {
    mergeable: 'unknown',
    mergeStateStatus: 'unknown',
    reviewDecision: 'unknown',
  } as const;
  /** `prev` holds the PR with merge facts no read settled (`mergeUnread`). */
  const unread = (before: Partial<PullRequest>) => ({
    ...snapshot([pr({ ...unknown, ...before })]),
    mergeUnread: [base.id],
  });

  it('takes them as they are read now: a PR ready all along is no news', () => {
    const next = snapshot([pr(ready())]);
    expect(diffSnapshots(unread({}), next, VIEWER)).toEqual([]);
    // Read once, then reset by a change: its next read is news.
    expect(types(snapshot([pr(unknown)]), next)).toEqual([
      ['ready_to_merge'],
      ['your_turn', 'ready_to_merge'],
    ]);
  });

  it('still tells what else changed', () => {
    expect(types(unread(ci('success')), snapshot([pr(ci('failure'))]))).toEqual([
      ['ci_failed'],
      ['your_turn', 'ci_failed'],
    ]);
  });

  it('gives the turn of a PR that arrived in a publication before its read', () => {
    const baseline = {
      ...snapshot([], '2026-10-04T09:00:00.000Z'),
      sectionScopes: { authored: 'q' },
    };
    const scoped = (s: Snapshot) => ({ ...s, sectionScopes: { authored: 'q' } });
    const next = scoped(snapshot([pr(ready())]));
    const arrival = diffSnapshots(scoped(unread({})), next, VIEWER, baseline);
    expect(arrival.map(({ type, reason }) => [type, reason])).toEqual([
      ['your_turn', 'ready_to_merge'],
    ]);
    // A section turned on since the baseline: no arrival.
    const off = { ...baseline, sectionScopes: {} };
    expect(diffSnapshots(scoped(unread({})), next, VIEWER, off)).toEqual([]);
    // Already the viewer's move when it arrived: its read tells it no second time.
    const asked = {
      author: { login: 'hubot', avatarUrl: '', isBot: false },
      requestedReviewers: [VIEWER],
    };
    const read = scoped(snapshot([pr(ready(asked))]));
    expect(diffSnapshots(scoped(unread(asked)), read, VIEWER, baseline)).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import type { CheckState, PrEventType, PullRequest, Snapshot } from '../model';
import { carrySettledChecks, diffSnapshots } from './diffSnapshots';
import {
  base,
  CLOSED,
  ci,
  comments,
  ended,
  FETCHED_AT,
  NEW_SHA,
  pr,
  ready,
  review,
  reviews,
  SHA,
  snapshot,
  VIEWER,
} from './diffSnapshots.test-support';

/** `actor` defaults to null and `at` to the poll time. */
type Expected = [type: PrEventType, actor?: string | null, at?: string];
type Case = [name: string, before: Partial<PullRequest>, after: Partial<PullRequest>, Expected[]];

const cases: Case[] = [
  // CI
  ['ci_failed: success -> failure', ci('success'), ci('failure'), [['ci_failed']]],
  ['ci_failed: pending -> failure', ci('pending'), ci('failure'), [['ci_failed']]],
  ['ci_failed: none -> failure', ci('none'), ci('failure'), [['ci_failed']]],
  [
    'ci_failed: a new head commit fails too',
    ci('failure'),
    ci('failure', NEW_SHA),
    [['ci_failed']],
  ],
  ['nothing: still failing on the same commit', ci('failure'), ci('failure'), []],
  ['ci_passed: failure -> success', ci('failure'), ci('success'), [['ci_passed']]],
  ['ci_passed: a new head commit passes', ci('failure'), ci('success', NEW_SHA), [['ci_passed']]],
  ['nothing: pending -> success', ci('pending'), ci('success'), []],
  ['nothing: failure -> pending', ci('failure'), ci('pending'), []],
  ['nothing: failure -> none', ci('failure'), ci('none', NEW_SHA), []],
  // Ready to merge
  ['ready_to_merge: mergeStateStatus clean', {}, ready(), [['ready_to_merge']]],
  ['ready_to_merge: approved, checks pass, mergeable', {}, ready(), [['ready_to_merge']]],
  [
    'ready_to_merge: no review needed, no checks',
    {},
    ready({ reviewDecision: 'none', ...ci('none') }),
    [['ready_to_merge']],
  ],
  ['nothing: approved but blocked by GitHub', {}, { reviewDecision: 'approved' }, []],
  [
    'nothing: no reviews or checks but blocked by GitHub',
    {},
    { reviewDecision: 'none', ...ci('none') },
    [],
  ],
  [
    'ready_to_merge: draft marked ready',
    { isDraft: true, mergeStateStatus: 'draft' },
    ready(),
    [['ready_to_merge']],
  ],
  ['nothing: still ready', ready(), ready({ headSha: NEW_SHA }), []],
  [
    'nothing: ready, auto-merge merges it',
    {},
    ready({ autoMerge: { method: 'merge', enabledBy: null } }),
    [],
  ],
  ['nothing: ready, the merge queue merges it', {}, ready({ inMergeQueue: true }), []],
  ['nothing: draft', {}, { isDraft: true, reviewDecision: 'approved' }, []],
  ['nothing: approved, checks pending', {}, { reviewDecision: 'approved', ...ci('pending') }, []],
  [
    'ci_failed: approved, checks failing',
    {},
    { reviewDecision: 'approved', ...ci('failure') },
    [['ci_failed']],
  ],
  [
    'nothing: approved, conflicting',
    {},
    { reviewDecision: 'approved', mergeable: 'conflicting' },
    [],
  ],
  [
    'nothing: approved, mergeable unknown',
    {},
    { reviewDecision: 'approved', mergeable: 'unknown' },
    [],
  ],
  ['nothing: merged while ready', ready(), { ...ready(), ...ended('merged', VIEWER) }, []],
  // Merged / closed
  ['merged by someone else', ready(), ended('merged', 'hubot'), [['merged', 'hubot', CLOSED]]],
  ['closed by someone else', {}, ended('closed', 'hubot'), [['closed', 'hubot', CLOSED]]],
  ['closed by an unknown actor', {}, ended('closed', null), [['closed', null, CLOSED]]],
  ['nothing: merged by the viewer', {}, ended('merged', VIEWER), []],
  ['nothing: closed by the viewer', {}, ended('closed', 'OCTOCAT'), []],
  ['nothing: already merged', ended('merged', 'hubot'), ended('merged', 'hubot'), []],
  ['nothing: unchanged', {}, {}, []],
];

describe('diffSnapshots', () => {
  it.each(cases)('%s', (_name, before, after, expected) => {
    const result = diffSnapshots(snapshot([pr(before)]), snapshot([pr(after)]), VIEWER);
    expect(result.map(({ type, actor, at }) => [type, actor, at])).toEqual(
      expected.map(([type, actor = null, at = FETCHED_AT]) => [type, actor, at]),
    );
  });

  it('builds the event from the next copy of the PR', () => {
    const after = pr({ title: 'Renamed', ...ci('failure') });
    const events = diffSnapshots(snapshot([pr()]), snapshot([after]), VIEWER);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      id: `${base.id}:ci_failed:${SHA}:1`,
      type: 'ci_failed',
      prId: base.id,
      repo: 'acme/widgets',
      number: 1,
      title: 'Renamed',
      url: 'https://github.com/acme/widgets/pull/1',
      actor: null,
      at: FETCHED_AT,
    });
  });

  it('returns nothing without a previous snapshot', () => {
    expect(diffSnapshots(null, snapshot([pr(ci('failure'))]), VIEWER)).toEqual([]);
  });

  it('returns nothing when the previous snapshot belongs to another account', () => {
    const prev = snapshot([pr()], FETCHED_AT, 'hubot');
    expect(diffSnapshots(prev, snapshot([pr(ci('failure'))]), VIEWER)).toEqual([]);
    const commented = snapshot([pr(comments(1, 'monalisa'))]);
    expect(diffSnapshots(prev, commented, 'HUBOT')).not.toEqual([]);
  });

  it('tells failing CI, requested changes and readiness on the viewer’s own PRs only', () => {
    const told = (login: string, viewerCanMerge = true) => {
      const author = { login, avatarUrl: '', isBot: false };
      const before = pr({ author, viewerCanMerge });
      const types = (after: Partial<PullRequest>) =>
        diffSnapshots(snapshot([before]), snapshot([{ ...before, ...after }]), VIEWER).map(
          ({ type }) => type,
        );
      return [
        ...types(ci('failure')),
        ...types(reviews(review('hubot', 'changes_requested'))),
        ...types(ready()),
        ...types(reviews(review('hubot', 'approved'))),
      ];
    };
    expect(told('OctoCat')).toEqual([
      'ci_failed',
      'changes_requested',
      'ready_to_merge',
      'approved',
    ]);
    expect(told('monalisa')).toEqual(['approved']);
    // Ready, but someone else has to merge it.
    expect(told('octocat', false)).toEqual(['ci_failed', 'changes_requested', 'approved']);
  });

  it('ignores PRs that left the scope and PRs that are new', () => {
    const gone = pr();
    const fresh = pr({ id: 'PR_new', ...ci('failure'), ...reviews(review('hubot', 'approved')) });
    expect(diffSnapshots(snapshot([gone]), snapshot([fresh]), VIEWER)).toEqual([]);
  });

  it('gives a repeated poll of the same change the same ids', () => {
    const prev = snapshot([pr(comments(0))]);
    const after = pr({
      ...ci('failure'),
      ...comments(1, 'hubot'),
      ...reviews(review('hubot', 'approved')),
    });
    const ids = (fetchedAt: string) =>
      diffSnapshots(prev, snapshot([after], fetchedAt), VIEWER).map(({ id }) => id);
    expect(ids(FETCHED_AT)).toEqual(ids('2026-10-06T09:02:00.000Z'));
    // CI, comment and review.
    expect(new Set(ids(FETCHED_AT)).size).toBe(3);
  });

  it('reports a duplicated review once', () => {
    const twice = [review('hubot', 'approved'), review('hubot', 'approved')];
    expect(
      diffSnapshots(snapshot([pr()]), snapshot([pr({ reviews: twice })]), VIEWER),
    ).toHaveLength(1);
  });

  it('sorts events of every PR by time, oldest first', () => {
    const one = pr();
    const two = pr({ id: 'PR_two', number: 2 });
    const next = snapshot([
      { ...one, ...ci('failure'), ...comments(1, 'hubot') },
      { ...two, ...reviews(review('hubot', 'approved')) },
    ]);
    const events = diffSnapshots(snapshot([one, two]), next, VIEWER);
    expect(events.map(({ type, number }) => [type, number])).toEqual([
      ['approved', 2],
      ['comment_new', 1],
      ['ci_failed', 1],
    ]);
  });
});

describe('checks across pending polls', () => {
  /**
   * Event types of each poll after the first, building every snapshot the way the poller does.
   * The first poll is on `SHA`, the others on `NEW_SHA` (a fix pushed).
   */
  function polls(...states: CheckState[]): PrEventType[][] {
    let prev: Snapshot | null = null;
    const events: PrEventType[][] = [];
    states.forEach((state, index) => {
      const next = snapshot([pr(ci(state, index === 0 ? SHA : NEW_SHA))]);
      next.settledChecks = carrySettledChecks(prev, next.pullRequests);
      if (prev) events.push(diffSnapshots(prev, next, VIEWER).map(({ type }) => type));
      prev = next;
    });
    return events;
  }

  it.each<[CheckState[], PrEventType[][]]>([
    [
      ['failure', 'pending', 'success'],
      [[], ['ci_passed']],
    ],
    [
      ['failure', 'pending', 'pending', 'success', 'success'],
      [[], [], ['ci_passed'], []],
    ],
    [
      ['success', 'pending', 'success'],
      [[], []],
    ],
    [
      ['none', 'pending', 'success'],
      [[], []],
    ],
    [['pending', 'success'], [[]]],
    [
      ['failure', 'pending', 'failure'],
      [[], ['ci_failed']],
    ],
    [
      ['failure', 'success', 'pending', 'success'],
      [['ci_passed'], [], []],
    ],
  ])('%j gives %j', (states, expected) => {
    expect(polls(...states)).toEqual(expected);
  });

  it('carries the settled state of pending PRs only', () => {
    const failing = snapshot([pr(ci('failure'))]);
    const pending = snapshot([pr(ci('pending', NEW_SHA))]);
    expect(carrySettledChecks(failing, pending.pullRequests)).toEqual({ [base.id]: 'failure' });
    expect(carrySettledChecks(failing, snapshot([pr(ci('success'))]).pullRequests)).toEqual({});
    expect(carrySettledChecks(null, pending.pullRequests)).toEqual({});
    expect(carrySettledChecks(snapshot([]), pending.pullRequests)).toEqual({});
  });
});

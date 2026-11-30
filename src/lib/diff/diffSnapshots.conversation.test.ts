/** Review and comment events of `diffSnapshots`: who said what, and whose words are news. */
import { describe, expect, it } from 'vitest';
import type { PrEventType, PullRequest } from '../model';
import { diffSnapshots } from './diffSnapshots';
import {
  botReport,
  COMMENTED,
  comments,
  FETCHED_AT,
  pr,
  REVIEWED,
  review,
  reviews,
  snapshot,
  VIEWER,
  YESTERDAY,
} from './diffSnapshots.test-support';

/** `actor` defaults to null and `at` to the poll time. */
type Expected = [type: PrEventType, actor?: string | null, at?: string];
type Case = [name: string, before: Partial<PullRequest>, after: Partial<PullRequest>, Expected[]];

const cases: Case[] = [
  // Reviews
  ['approved', {}, reviews(review('hubot', 'approved')), [['approved', 'hubot', REVIEWED]]],
  [
    'changes_requested',
    {},
    reviews(review('hubot', 'changes_requested')),
    [['changes_requested', 'hubot', REVIEWED]],
  ],
  [
    'review_new: commented',
    {},
    reviews(review('hubot', 'commented')),
    [['review_new', 'hubot', REVIEWED]],
  ],
  ['nothing: a new review already dismissed', {}, reviews(review('hubot', 'dismissed')), []],
  ["nothing: the viewer's own review", {}, reviews(review(VIEWER, 'approved')), []],
  ['nothing: viewer matched case-insensitively', {}, reviews(review('OctoCat', 'commented')), []],
  [
    'nothing: a known review id',
    reviews(review('hubot', 'approved')),
    reviews(review('hubot', 'approved')),
    [],
  ],
  [
    'nothing: a known review that got dismissed',
    reviews(review('hubot', 'approved')),
    reviews({ ...review('hubot', 'approved'), state: 'dismissed' }),
    [],
  ],
  [
    'one event per new review, by time',
    reviews(review('monalisa', 'commented', YESTERDAY)),
    reviews(
      review('hubot', 'changes_requested', '2026-10-06T08:10:00Z'),
      review('monalisa', 'approved', '2026-10-06T08:05:00Z'),
      review('monalisa', 'commented', YESTERDAY),
    ),
    [
      ['approved', 'monalisa', '2026-10-06T08:05:00Z'],
      ['changes_requested', 'hubot', '2026-10-06T08:10:00Z'],
    ],
  ],
  // Comments
  [
    'comment_new by someone else',
    comments(1, 'hubot', YESTERDAY),
    comments(2, 'monalisa'),
    [['comment_new', 'monalisa', COMMENTED]],
  ],
  [
    'comment_new: the first comment',
    comments(0),
    comments(1, 'hubot'),
    [['comment_new', 'hubot', COMMENTED]],
  ],
  ["nothing: the viewer's own comment", comments(1, 'hubot', YESTERDAY), comments(2, VIEWER), []],
  ['nothing: review comments, same latest comment', comments(1, 'hubot'), comments(3, 'hubot'), []],
  ['nothing: review comments, no issue comment', comments(0), comments(2), []],
  [
    'nothing: count unchanged (deleted + added)',
    comments(2, 'hubot', YESTERDAY),
    comments(2, 'monalisa'),
    [],
  ],
  [
    "nothing: a bot's report",
    comments(1, 'hubot', YESTERDAY),
    botReport(comments(1, 'hubot', YESTERDAY)),
    [],
  ],
  [
    "comment_new: a person's comment, then a bot's report",
    comments(1, 'hubot', YESTERDAY),
    botReport(comments(2, 'monalisa')),
    [['comment_new', 'monalisa', COMMENTED]],
  ],
  [
    'comment_new: after a stored snapshot without lastHumanComment',
    { ...botReport(comments(0), YESTERDAY), lastHumanComment: undefined },
    comments(2, 'monalisa'),
    [['comment_new', 'monalisa', COMMENTED]],
  ],
  [
    "nothing: a stored snapshot's latest comment is newer than the person's",
    { ...botReport(comments(1, 'monalisa')), lastHumanComment: undefined },
    botReport(comments(1, 'monalisa'), '2026-10-06T08:55:00Z'),
    [],
  ],
  [
    "nothing: a bot's comment-only review",
    {},
    reviews({ ...review('copilot', 'commented'), isBot: true }),
    [],
  ],
  [
    "approved: a bot's approval is still told",
    {},
    reviews({ ...review('renovate', 'approved'), isBot: true }),
    [['approved', 'renovate', REVIEWED]],
  ],
];

describe('diffSnapshots: reviews and comments', () => {
  it.each(cases)('%s', (_name, before, after, expected) => {
    const result = diffSnapshots(snapshot([pr(before)]), snapshot([pr(after)]), VIEWER);
    expect(result.map(({ type, actor, at }) => [type, actor, at])).toEqual(
      expected.map(([type, actor = null, at = FETCHED_AT]) => [type, actor, at]),
    );
  });
});

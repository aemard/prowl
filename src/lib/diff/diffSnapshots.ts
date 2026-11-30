/**
 * What changed between two polls, as `PrEvent`s for the notifier. Pure. PRs are compared one
 * by one. A PR only in `prev` gives nothing: it simply left the search scope. A PR only in
 * `next` has no baseline: it only says when it arrived as the viewer's move (see `arrived`).
 */

import { sameLogin } from '../login';
import { awaitsMerge, isReadyToMerge, mergeFacts } from '../mergeEligibility';
import type {
  PrEvent,
  PrEventType,
  PullRequest,
  ReviewState,
  Snapshot,
  TurnReason,
} from '../model';
import { turnIn } from '../turn/whoseTurn';
import { ciOutcome } from './checkTransitions';

/** Dismissed reviews no longer count, so they are not news. */
const REVIEW_EVENTS: Partial<Record<ReviewState, PrEventType>> = {
  approved: 'approved',
  changes_requested: 'changes_requested',
  commented: 'review_new',
};

export { carrySettledChecks } from './checkTransitions';

type Add = (
  type: PrEventType,
  key: string,
  actor: string | null,
  at: string,
  reason?: TurnReason,
) => void;

/**
 * Up to when `prev` saw GitHub, in GitHub's time: when its poll started (`fetchedAt`), or the
 * newest update it read when that is earlier, so a local clock running ahead never hides a
 * change. The start, not the end: a section searched early misses what changed during the poll.
 */
function seenUntil(prev: Snapshot): number {
  const fetched = Date.parse(prev.fetchedAt);
  const updates = Object.values(prev.pullRequests).map(({ updatedAt }) => Date.parse(updatedAt));
  return updates.length ? Math.min(fetched, Math.max(...updates)) : fetched;
}

/**
 * A PR new to `prev` is news when GitHub changed it since and a section of `next` found it with
 * the search `prev` ran too (`sectionScopes`). One that only shows up because a section was
 * turned on, a query, filter or limit changed, or an earlier search missed it, is not.
 */
function arrived(prev: Snapshot, next: Snapshot, pr: PullRequest, since: number): boolean {
  if (!(Date.parse(pr.updatedAt) > since)) return false;
  return Object.entries(next.sections).some(([id, ids]) => {
    const scope = next.sectionScopes?.[id];
    return ids.includes(pr.id) && scope !== undefined && prev.sectionScopes?.[id] === scope;
  });
}

/** The events of a PR in both snapshots, except the turn. */
function changes(prev: Snapshot, next: Snapshot, before: PullRequest, pr: PullRequest, add: Add) {
  const outcome = ciOutcome(prev, before, pr);
  if (outcome)
    add(outcome, `${pr.headSha}:${(prev.ciOutcomes?.[pr.id] ?? 0) + 1}`, null, next.fetchedAt);

  const known = new Set(before.reviews.map(({ id }) => id));
  for (const review of pr.reviews) {
    const type = REVIEW_EVENTS[review.state];
    if (type && !known.has(review.id)) add(type, review.id, review.author, review.submittedAt);
  }

  // The count includes review comments, which the review events already report: only a
  // newer latest issue comment is a new comment.
  const comment = pr.lastComment;
  if (
    comment &&
    pr.commentCount > before.commentCount &&
    comment.createdAt > (before.lastComment?.createdAt ?? '')
  )
    add('comment_new', comment.createdAt, comment.author, comment.createdAt);

  // With auto-merge on or in a merge queue, GitHub merges it itself: `merged` follows.
  if (awaitsMerge(pr) && !isReadyToMerge(before))
    add('ready_to_merge', pr.headSha, null, next.fetchedAt);

  if (before.state === 'open' && pr.state !== 'open')
    add(pr.state, pr.headSha, pr.closedBy, pr.updatedAt);
}

/**
 * A PR that became the viewer's move (or arrived as it). A review asked of them is
 * `review_requested`, keyed by the update that asked; any other reason is `your_turn`.
 */
function turnChange(
  prev: Snapshot,
  next: Snapshot,
  before: PullRequest | undefined,
  pr: PullRequest,
  add: Add,
) {
  const turn = turnIn(next, pr);
  if (turn.owner !== 'you' || (before && turnIn(prev, before).owner === 'you')) return;
  if (turn.reason === 'review_requested') add('review_requested', pr.updatedAt, null, pr.updatedAt);
  else add('your_turn', `${turn.reason}:${turn.since}`, null, next.fetchedAt, turn.reason);
}

/**
 * Events for the changes from `prev` to `next`, oldest first. `prev` null (first poll) or taken
 * for another account gives none. Changes the viewer made (their reviews, comments, merges)
 * are left out. Ids are `<pr id>:<type>:<key>` and do not depend on when the poll ran, so a
 * repeated poll yields the same ids; `at` is GitHub's time, or `next.fetchedAt` for check,
 * ready-to-merge and turn changes, whose time the snapshot does not carry (for a progressive
 * publication, the baseline's: the last complete read before the change). A poll diffs each of
 * its publications against the snapshot it started from (see `unemitted`). Merge facts `prev`
 * never read (`mergeUnread`) are taken as they are read now, so they are no news; facts a change
 * reset since their last read (`mergeLastRead`) are compared as last read.
 */
export function diffSnapshots(
  prev: Snapshot | null,
  next: Snapshot,
  viewerLogin: string,
): PrEvent[] {
  if (!prev || !sameLogin(prev.viewer.login, viewerLogin)) return [];
  const since = seenUntil(prev);
  const events = new Map<string, PrEvent>();

  for (const pr of Object.values(next.pullRequests)) {
    const stored = prev.pullRequests[pr.id];
    if (!stored && !arrived(prev, next, pr, since)) continue;
    // Facts never read are taken as read now; facts a change reset, as last read before it.
    const read = prev.mergeUnread?.includes(pr.id) ? mergeFacts(pr) : prev.mergeLastRead?.[pr.id];
    const before = stored && read ? { ...stored, ...read } : stored;
    const { id: prId, repo, number, title, url } = pr;
    const add: Add = (type, key, actor, at, reason) => {
      if (sameLogin(actor, viewerLogin)) return;
      const id = `${prId}:${type}:${key}`;
      const event = { id, type, prId, repo: repo.nameWithOwner, number, title, url, actor, at };
      events.set(id, reason ? { ...event, reason } : event);
    };
    if (before) changes(prev, next, before, pr, add);
    // Even when an event above tells the same: only the notifier knows which of them the
    // settings let through (`filterEvents`).
    turnChange(prev, next, before, pr, add);
  }
  return [...events.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/**
 * The `events` of a publication that the poll's earlier publications did not give, recorded in
 * `emitted`. Each publication is diffed against the poll's baseline, so a change read early is
 * told once, and one read late (a PR merged out of the first section's search) is still told.
 * A PR becomes the viewer's move once per poll, whatever reason its later reads give.
 */
export function unemitted(events: PrEvent[], emitted: Set<string>): PrEvent[] {
  const key = ({ id, prId, type }: PrEvent) =>
    type === 'your_turn' || type === 'review_requested' ? `${prId}:turn` : id;
  const fresh = events.filter((event) => !emitted.has(key(event)));
  for (const event of fresh) emitted.add(key(event));
  return fresh;
}

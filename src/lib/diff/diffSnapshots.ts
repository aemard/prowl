/**
 * What changed between two polls, as `PrEvent`s for the notifier. Pure. PRs are compared one by
 * one. A PR only in `prev` gives nothing: leaving the search scope is not news. A PR only in
 * `next` has no baseline, so the only news it can be is the viewer's move (see `arrived`).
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
 * How far `prev` saw GitHub, in GitHub's time: when its poll started (`fetchedAt`), or its newest
 * `updatedAt` if that is earlier, so a local clock running ahead never hides a change. The start,
 * not the end, because a section searched early misses what changed later in the poll.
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

/**
 * When the latest person's comment `before` read was posted. A snapshot stored before Prowl read
 * `lastHumanComment` has only `lastComment`: a person's comment newer than it, whoever posted
 * it, is new.
 */
function humanSeen(before: PullRequest): string {
  const seen = before.lastHumanComment === undefined ? before.lastComment : before.lastHumanComment;
  return seen?.createdAt ?? '';
}

/** The events of a PR in both snapshots, except the turn. */
function changes(prev: Snapshot, next: Snapshot, before: PullRequest, pr: PullRequest, add: Add) {
  const outcome = ciOutcome(prev, before, pr);
  if (outcome)
    add(outcome, `${pr.headSha}:${(prev.ciOutcomes?.[pr.id] ?? 0) + 1}`, null, next.fetchedAt);

  // A bot's comment-only review (Copilot code review, CodeRabbit) is no more news than its issue
  // comments: both come after every push, and whose turn it is ignores them too.
  const known = new Set(before.reviews.map(({ id }) => id));
  for (const review of pr.reviews) {
    const type = REVIEW_EVENTS[review.state];
    if (type && !known.has(review.id) && !(type === 'review_new' && review.isBot))
      add(type, review.id, review.author, review.submittedAt);
  }

  // The count includes review comments, which the review events already report: only a
  // newer latest person's issue comment is a new comment. A bot's report never is.
  const comment = pr.lastHumanComment;
  if (comment && pr.commentCount > before.commentCount && comment.createdAt > humanSeen(before))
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
 * Events for the changes from `prev` to `next`, oldest first. None when `prev` is null (first
 * poll) or another account's, and none for what the viewer did (their reviews, comments, merges).
 *
 * Ids are `<pr id>:<type>:<key>` and never hold the poll time, so a repeated poll yields the same
 * ids for the notifier to dedupe. `at` is GitHub's time where the snapshot has one. Check,
 * ready-to-merge and turn changes have none and take `next.fetchedAt`; for a publication that is
 * the baseline's, the last complete read before the change.
 *
 * Merge facts `prev` never read (`mergeUnread`) count as read now, so a first read is no news.
 * Facts a change reset (`mergeLastRead`) are compared as last read. A poll diffs each of its
 * publications against its baseline (see `unemitted`).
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
 * The `events` of a publication that no earlier publication of the poll gave; records them in
 * `emitted`. Every publication is diffed against the poll's baseline, so a change read early is
 * told once and a change read late (a PR merged out of the first section) is still told. A PR
 * becomes the viewer's move once per poll, whatever reason a later read gives.
 */
export function unemitted(events: PrEvent[], emitted: Set<string>): PrEvent[] {
  const key = ({ id, prId, type }: PrEvent) =>
    type === 'your_turn' || type === 'review_requested' ? `${prId}:turn` : id;
  const fresh = events.filter((event) => !emitted.has(key(event)));
  for (const event of fresh) emitted.add(key(event));
  return fresh;
}

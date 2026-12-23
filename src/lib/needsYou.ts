/**
 * What a pull request needs from the viewer, from what GitHub states and nothing guessed: no dates
 * compared, no comments read. The toolbar badge counts it, and the inactive fold never hides it.
 */
import { sameLogin } from './login';
import { awaitsMerge, failingChecksBlock } from './mergeEligibility';
import { listedPullRequests, type PullRequest, type Snapshot } from './model';

export type Need =
  | 'review_requested'
  | 'ci_failed'
  | 'changes_requested'
  | 'conflicts'
  | 'ready_to_merge';

/**
 * Whether changes are requested, as GitHub decides it. Where no review is required it decides
 * nothing, but a reviewer still asked for changes.
 */
export const changesRequested = (pr: PullRequest): boolean =>
  pr.reviewDecision === 'changes_requested' ||
  (pr.reviewDecision === 'none' && pr.reviews.some(({ state }) => state === 'changes_requested'));

/**
 * Changes are requested and the author has not asked every asking reviewer to look again. The
 * card keeps its "Changes requested" chip until they answer, as GitHub does: it is then on them.
 */
function changesOutstanding(pr: PullRequest): boolean {
  if (!changesRequested(pr)) return false;
  const asking = pr.reviews.filter(({ state }) => state === 'changes_requested');
  return !(
    asking.length > 0 &&
    asking.every(({ author }) => pr.requestedReviewers.some((login) => sameLogin(login, author)))
  );
}

/**
 * Someone else's PR needs the viewer when their review is requested; their own when it is broken
 * or ready for them to merge. A draft or a closed PR needs nobody.
 */
export function needsYou(pr: PullRequest, viewerLogin: string): Need[] {
  if (pr.state !== 'open' || pr.isDraft) return [];
  if (!sameLogin(pr.author?.login, viewerLogin))
    return pr.requestedReviewers.some((login) => sameLogin(login, viewerLogin))
      ? ['review_requested']
      : [];
  const needs: [Need, boolean][] = [
    ['ci_failed', failingChecksBlock(pr)],
    ['changes_requested', changesOutstanding(pr)],
    ['conflicts', pr.mergeable === 'conflicting'],
    ['ready_to_merge', awaitsMerge(pr) && pr.viewerCanMerge],
  ];
  return needs.flatMap(([need, applies]) => (applies ? [need] : []));
}

/** The ids of the listed PRs that need the viewer. */
export const needsYouIds = (snapshot: Snapshot): Set<string> =>
  new Set(
    listedPullRequests(snapshot)
      .filter((pr) => needsYou(pr, snapshot.viewer.login).length > 0)
      .map(({ id }) => id),
  );

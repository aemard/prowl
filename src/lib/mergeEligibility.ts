/**
 * Whether GitHub would merge a pull request now, and whether anyone has to: the one rule the
 * diff engine, "whose turn", the badge, the stacks and the card's chips and merge controls share.
 * Pure and dependency-free, so none of them imports another to reach it.
 */
import type { PullRequest } from './model';

/**
 * Open, not a draft, mergeable, and GitHub's verdict lets it through (`clean`; `unstable` means
 * only a check that is not required fails; `has_hooks`) with its review requirement met or
 * absent. Local facts never override a `blocked`, `behind` or `unknown` verdict.
 */
export function isReadyToMerge(pr: PullRequest): boolean {
  return (
    pr.state === 'open' &&
    !pr.isDraft &&
    pr.mergeable === 'mergeable' &&
    ['clean', 'unstable', 'has_hooks'].includes(pr.mergeStateStatus) &&
    (pr.reviewDecision === 'approved' || pr.reviewDecision === 'none')
  );
}

type MergeFactFields = Pick<PullRequest, 'mergeable' | 'mergeStateStatus' | 'reviewDecision'>;

/** The fields `ProwlMergeState` reads (see `MERGE_STATE_QUERY`). */
export type MergeFacts = Pick<
  PullRequest,
  | 'reviewDecision'
  | 'mergeable'
  | 'mergeStateStatus'
  | 'viewerCanUpdate'
  | 'viewerCanMergeAsAdmin'
  | 'viewerCanEnableAutoMerge'
  | 'viewerCanDisableAutoMerge'
>;

export const mergeFacts = (pr: PullRequest): MergeFacts => ({
  reviewDecision: pr.reviewDecision,
  mergeable: pr.mergeable,
  mergeStateStatus: pr.mergeStateStatus,
  viewerCanUpdate: pr.viewerCanUpdate,
  viewerCanMergeAsAdmin: pr.viewerCanMergeAsAdmin === true,
  viewerCanEnableAutoMerge: pr.viewerCanEnableAutoMerge === true,
  viewerCanDisableAutoMerge: pr.viewerCanDisableAutoMerge === true,
});

/**
 * GitHub's merge facts of `pr` were read: until then nothing decides on them (whose turn, the
 * readiness line, the merge offers) and the poll reads them again. The review decision counts:
 * an unread one could hide a required review.
 */
export const mergeFactsKnown = (pr: MergeFactFields): boolean =>
  pr.mergeable !== 'unknown' &&
  pr.mergeStateStatus !== 'unknown' &&
  pr.reviewDecision !== 'unknown';

/**
 * GitHub is still computing mergeability (after a push, or a base that moved): a read like this
 * settles nothing, so the facts carried for the head stand. Not the review decision, which
 * GitHub does not compute later: an unknown one in a read is an answer Prowl cannot read, and
 * stands as unknown rather than keeping an older decision.
 */
export const mergeabilityPending = (pr: Omit<MergeFactFields, 'reviewDecision'>): boolean =>
  pr.mergeable === 'unknown' || pr.mergeStateStatus === 'unknown';

/**
 * Failing checks hold it back: some check fails and GitHub has not called the failure optional
 * (`unstable`: only checks that are not required fail, the PR may merge). An unread verdict
 * counts as blocking. Whose turn ("Fix CI"), the badge's red, stack states and the card's CI chip
 * share it; the readiness line sharpens it per check once the detail is loaded.
 */
export const failingChecksBlock = (pr: PullRequest): boolean =>
  pr.checks.state === 'failure' && pr.mergeStateStatus !== 'unstable';

/**
 * GitHub merges it without anyone's click: auto-merge is on, or it sits in a merge queue.
 * Such a PR is neither news when it turns ready nor anyone's move.
 */
export const mergesItself = (pr: PullRequest): boolean =>
  pr.state === 'open' && (pr.autoMerge !== null || pr.inMergeQueue === true);

/** Ready, and waiting for someone to merge it (see `mergesItself`). */
export const awaitsMerge = (pr: PullRequest): boolean => isReadyToMerge(pr) && !mergesItself(pr);

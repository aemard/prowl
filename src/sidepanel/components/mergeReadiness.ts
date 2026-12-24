/**
 * Why a pull request can or cannot be merged, in plain words: one line per blocker
 * ("1 approval needed", "Conflicts with main"). Pure and table-tested; `MergeDialog` lists them all,
 * `PullRequestDetails` those the rest of the open card does not say (`onCard`). Works from the
 * list's data alone and sharpens (which checks are required, how many approvals) once the detail
 * is loaded.
 */

import { countMessage, t } from '../../lib/i18n';
import { isReadyToMerge, mergeFactsKnown } from '../../lib/mergeEligibility';
import type { PullRequest, PullRequestDetail } from '../../lib/model';
import type { Tone } from './ui/cx';

export interface MergeLine {
  tone: Tone;
  text: string;
  link?: string;
  /** The open card already says it: its chips, checks, reviewers or conversations. */
  onCard?: true;
}

function reviewLine(pr: PullRequest, detail: PullRequestDetail | undefined): MergeLine | null {
  if (pr.reviewDecision === 'changes_requested') {
    const by = pr.reviews.filter(({ state }) => state === 'changes_requested');
    return {
      tone: 'danger',
      onCard: true,
      text:
        by.length > 0
          ? t('changesRequestedBy', by.map((r) => r.author).join(', '))
          : t('changesRequested2'),
    };
  }
  if (pr.reviewDecision !== 'review_required') return null;
  const approvals = pr.reviews.filter(({ state }) => state === 'approved').length;
  const missing =
    detail?.requiredApprovals &&
    !pr.incomplete?.includes('reviews') &&
    !detail.warnings?.some(
      (warning) => warning.includes('reviews') || warning === t('reviewsNotLoaded'),
    )
      ? Math.max(detail.requiredApprovals - approvals, 1)
      : 0;
  return missing > 0
    ? { tone: 'attention', text: countMessage(missing, 'approvalNeeded', 'approvalsNeeded') }
    : { tone: 'attention', text: t('reviewRequired'), onCard: true };
}

function checkLines(pr: PullRequest, detail: PullRequestDetail | undefined): MergeLine[] {
  // No checks in the detail although the PR has some: the token could not read them.
  const listed =
    detail?.checks.length &&
    detail.checks.length >= detail.checksTotal &&
    detail.checks.every((check) => check.required !== null)
      ? detail.checks
      : undefined;
  const lines: MergeLine[] = [];
  const { failed, pending } = pr.checks;
  if (failed > 0) {
    const required = listed
      ? listed.filter((check) => check.required && check.state === 'failed').length
      : failed;
    lines.push(
      required > 0 && (listed || pr.mergeStateStatus !== 'unstable')
        ? {
            tone: 'danger',
            onCard: true,
            text: listed
              ? countMessage(required, 'requiredCheckFailed', 'requiredChecksFailed')
              : countMessage(required, 'checkFailed', 'checksFailed'),
          }
        : {
            tone: 'neutral',
            onCard: true,
            text: countMessage(failed, 'optionalCheckFailed', 'optionalChecksFailed'),
          },
    );
  }
  const waiting = listed
    ? listed.filter((check) => check.required && check.state === 'pending').length
    : pr.mergeStateStatus === 'blocked'
      ? pending
      : 0;
  if (waiting > 0) {
    lines.push({
      tone: 'attention',
      onCard: true,
      text: listed
        ? countMessage(waiting, 'requiredCheckRunning', 'requiredChecksRunning')
        : countMessage(waiting, 'checkRunning', 'checksRunning2'),
    });
  }
  return lines;
}

/** None when it is ready (its chip says so). A `neutral` line informs; any other is a blocker. */
export function mergeReadiness(
  pr: PullRequest,
  detail?: PullRequestDetail,
  refreshed = false,
): MergeLine[] {
  if (pr.state === 'merged') {
    return [{ tone: 'done', text: pr.closedBy ? t('mergedBy', pr.closedBy) : t('merged') }];
  }
  if (pr.state === 'closed') {
    return [{ tone: 'neutral', text: t('closedWithoutMerging') }];
  }
  const lines: MergeLine[] = [];
  if (pr.isDraft) lines.push({ tone: 'attention', text: t('draft'), onCard: true });
  const review = reviewLine(pr, detail);
  if (review) lines.push(review);
  if (pr.mergeable === 'conflicting') {
    lines.push({
      tone: 'warning',
      text: t('conflictsWith', pr.baseRefName),
      link: t('resolveOnGitHub'),
    });
  }
  if (pr.mergeStateStatus === 'behind') {
    lines.push({ tone: 'warning', text: t('behind', pr.baseRefName) });
  }
  lines.push(...checkLines(pr, detail));
  if (detail?.requiresConversationResolution && pr.unresolvedThreads > 0) {
    lines.push({
      tone: 'attention',
      onCard: true,
      text: countMessage(pr.unresolvedThreads, 'conversationToResolve', 'conversationsToResolve'),
    });
  }
  if (!mergeFactsKnown(pr)) {
    lines.push({
      tone: 'attention',
      text: refreshed ? t('mergeStatusUnknown') : t('checkingMergeStatus'),
      ...(refreshed ? { link: t('openOnGitHub') } : {}),
    });
  } else if (!isReadyToMerge(pr) && lines.every(({ tone }) => tone === 'neutral')) {
    lines.push({ tone: 'attention', text: t('blockedByBranchRules'), link: t('detailsOnGitHub') });
  }
  return lines;
}

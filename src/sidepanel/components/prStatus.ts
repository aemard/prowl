/**
 * What a pull request card says about a PR, as plain data: the status chips (draft, CI, review,
 * merge) and the sentence a screen reader gets for the whole card. Pure, so it is table-tested;
 * `PullRequestCard` only picks an icon per `StatusIcon` and renders.
 */

import { countMessage, t } from '../../lib/i18n';
import { failingChecksBlock, isReadyToMerge } from '../../lib/mergeEligibility';
import type { CheckSummary, MergeMethod, PullRequest } from '../../lib/model';
import { changesRequested } from '../../lib/needsYou';
import { formatDuration, formatRelativeTime } from '../../lib/time/relative';
import type { Tone } from './ui/cx';

export type StatusIcon =
  | 'closed'
  | 'draft'
  | 'check'
  | 'x'
  | 'dot'
  | 'diff'
  | 'eye'
  | 'alert'
  | 'merge';

interface Status {
  id: 'state' | 'draft' | 'ci' | 'review' | 'merge';
  tone: Tone;
  icon: StatusIcon;
  /** Short chip text. */
  label: string;
  /** Full sentence for the tooltip and the card's accessible name. */
  detail: string;
}

/** How GitHub names each merge method in its merge box. */
const MERGE_METHOD_NAMES: Record<MergeMethod, string> = {
  get merge() {
    return t('mergeCommit');
  },
  get squash() {
    return t('squashMethod');
  },
  get rebase() {
    return t('rebaseMethod');
  },
};

/**
 * CI rollup chip, or null when the commit has no checks. A failure that does not `block` (only
 * optional checks fail, `failingChecksBlock`) is neutral, not red.
 */
export function ciStatus(checks: CheckSummary, block = true): Status | null {
  const { failed, pending, passed, neutral, total } = checks;
  const counts = [
    failed && countMessage(failed, 'failed2One', 'failed2'),
    pending && countMessage(pending, 'pending2One', 'pending2'),
    passed && countMessage(passed, 'passed2One', 'passed2'),
    neutral && countMessage(neutral, 'skipped2One', 'skipped2'),
  ]
    .filter(Boolean)
    .join(', ');
  const of = `${counts} (${countMessage(total, 'checkCountOne', 'checkCountOther')})`;
  switch (checks.state) {
    case 'failure':
      return {
        id: 'ci',
        tone: block ? 'danger' : 'neutral',
        icon: 'x',
        label: countMessage(failed, 'failingOne', 'failing'),
        detail: t(block ? 'checksFailing' : 'checksFailingOptional', of),
      };
    case 'pending':
      return {
        id: 'ci',
        tone: 'attention',
        icon: 'dot',
        label: countMessage(pending, 'pending2One', 'pending2'),
        detail: t('checksRunning', of),
      };
    case 'success':
      return {
        id: 'ci',
        tone: 'success',
        icon: 'check',
        label: passed > 0 ? countMessage(passed, 'passed2One', 'passed2') : t('passed'),
        detail: t('checksPassed', of),
      };
    default:
      return null;
  }
}

function reviewStatus(pr: PullRequest): Status | null {
  switch (changesRequested(pr) ? 'changes_requested' : pr.reviewDecision) {
    case 'approved':
      return {
        id: 'review',
        tone: 'success',
        icon: 'check',
        label: t('approved2'),
        detail: t('approved2'),
      };
    case 'changes_requested':
      return {
        id: 'review',
        tone: 'danger',
        icon: 'diff',
        label: t('changesRequested2'),
        detail: t('changesRequested2'),
      };
    case 'review_required':
      // Nobody is expected to review a draft yet.
      return pr.isDraft
        ? null
        : {
            id: 'review',
            tone: 'attention',
            icon: 'eye',
            label: t('reviewRequired'),
            detail: t('reviewRequired'),
          };
    default:
      return null;
  }
}

const mergeChip = (label: string, detail: string, tone: Tone = 'neutral'): Status => ({
  id: 'merge',
  tone,
  icon: 'merge',
  label,
  detail,
});

/** Conflicts, who merges it (the merge queue, auto-merge), or ready to merge; else nothing. */
function mergeStatus(pr: PullRequest, ready: boolean): Status | null {
  if (pr.mergeable === 'conflicting')
    return { ...mergeChip(t('conflicts'), t('hasMergeConflicts'), 'warning'), icon: 'alert' };
  if (pr.state !== 'open') return null;
  if (pr.inMergeQueue) return mergeChip(t('inMergeQueueShort'), t('inMergeQueueShort'));
  if (pr.autoMerge) {
    const method = MERGE_METHOD_NAMES[pr.autoMerge.method];
    const by = pr.autoMerge.enabledBy;
    return mergeChip(
      t('autoMerge'),
      by ? t('autoMergeBy', method, by) : t('autoMergeMethod', method),
    );
  }
  if (!ready) return null;
  // Ready, but not the viewer's to merge: the chip says who merges it.
  const detail = pr.viewerCanMerge ? t('readyToMerge2') : t('readyAwaitsMaintainer');
  return mergeChip(t('readyToMerge2'), detail, 'success');
}

/**
 * Chips in reading order: how it ended, or Draft, CI, review, then the merge chip. One chip per fact, and none for
 * a fact another says: "Ready to merge" already says approved and passing.
 */
export function pullRequestStatuses(pr: PullRequest): Status[] {
  // Nothing is left to wait for: how it ended is the only fact.
  if (pr.state !== 'open') {
    const merged = pr.state === 'merged';
    const label = t(merged ? 'merged' : 'closed');
    const look = merged
      ? ({ tone: 'done', icon: 'merge' } as const)
      : ({ tone: 'danger', icon: 'closed' } as const);
    return [{ id: 'state', ...look, label, detail: label }];
  }
  const ready = isReadyToMerge(pr);
  const ci = ciStatus(pr.checks, failingChecksBlock(pr));
  const chips: (Status | null)[] = [
    pr.isDraft
      ? { id: 'draft', tone: 'neutral', icon: 'draft', label: t('draft'), detail: t('draft') }
      : null,
    ready && ci?.tone === 'success' ? null : ci,
    ready && pr.reviewDecision === 'approved' ? null : reviewStatus(pr),
    mergeStatus(pr, ready),
  ];
  return chips.filter((chip) => chip !== null);
}

/** "No activity for 40 days", for a card in its section's inactive fold. */
export const inactiveFor = (pr: Pick<PullRequest, 'updatedAt'>, now: number) =>
  t('noActivityFor', formatDuration(now - Date.parse(pr.updatedAt), 'short'));

/**
 * One sentence per fact, for the card's accessible description (its name is the title). A card
 * in the inactive fold says for how long instead of when it was opened, as it shows.
 */
export function describePullRequest(
  pr: PullRequest,
  statuses: Status[],
  unseen: boolean,
  now: number,
  inactive = false,
): string {
  const by = pr.author ? t('authorBy', pr.author.login) : '';
  const facts = [
    ...statuses.map((status) => status.detail),
    pr.unresolvedThreads > 0 &&
      countMessage(pr.unresolvedThreads, 'unresolvedCountOne', 'unresolvedCountOther'),
    pr.commentCount > 0 && countMessage(pr.commentCount, 'commentCountOne', 'commentCountOther'),
    pr.labels.length > 0 && t('labels', pr.labels.map((label) => label.name).join(', ')),
    t('updated2', formatRelativeTime(pr.updatedAt, now)),
    inactive ? inactiveFor(pr, now) : t('opened', formatRelativeTime(pr.createdAt, now)),
    unseen && t('unseenChanges'),
  ].filter(Boolean);
  return `${pr.repo.nameWithOwner}#${pr.number}${by}. ${facts.join('. ')}`;
}

/** The one a row with room for a single mark shows: what blocks, then what can be done. */
export function mainStatus(statuses: Status[]): Status | undefined {
  const rank = ({ id, tone }: Status) => {
    if (id === 'state') return 0;
    if (tone === 'danger') return 1;
    if (tone === 'warning') return 2;
    if (id === 'draft') return 3;
    if (id === 'merge') return 4;
    return tone === 'attention' ? 5 : 6;
  };
  return [...statuses].sort((a, b) => rank(a) - rank(b))[0];
}

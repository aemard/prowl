/**
 * Expanded cards and their details. Module signals, like the list's tab and filter, so an
 * expanded card stays open across background refreshes, tab switches and a visit to Settings.
 * Details are fetched when a card is expanded (never polled; `loadDetail`, with the details
 * chunk) and kept in memory only.
 */
import { signal } from '@preact/signals';
import type { PullRequest, PullRequestDetail } from '../../lib/model';
import { wide } from './fullPage';
import { onAccountChange } from './store';

export interface DetailEntry {
  /** What the entry was fetched for (`detailKey`); another key means the PR has changed since. */
  key: string;
  /** The last detail that loaded, kept while a newer one loads or fails. */
  detail?: PullRequestDetail;
  /** The `mergeKey` (`loadDetail.ts`) that `detail` was read for. */
  mergeKey?: string;
  error?: string;
  loading: boolean;
}

/** Ids of the expanded cards. */
export const expandedIds = signal<readonly string[]>([]);
/** PR id -> its detail. */
export const details = signal<Readonly<Record<string, DetailEntry>>>({});

/**
 * Changes with the data the detail reads. Merge facts already update directly from the list;
 * their unknown -> verified transition must not fetch the same checks and reviewers twice.
 */
export const detailKey = (pr: PullRequest) =>
  JSON.stringify([
    pr.headSha,
    pr.baseRefName,
    pr.allowedMergeMethods,
    pr.updatedAt,
    [
      pr.checks.state,
      pr.checks.total,
      pr.checks.passed,
      pr.checks.failed,
      pr.checks.pending,
      pr.checks.neutral,
    ],
    pr.reviews.map((review) => [review.id, review.state, review.submittedAt, review.author]),
    pr.requestedReviewers,
  ]);

/**
 * What is known of `pr`'s detail as the PR is now: the loaded detail, or that reading it failed;
 * neither while it loads (an older detail does not count: the PR changed since).
 */
export function detailOf(pr: PullRequest): { detail?: PullRequestDetail; failed: boolean } {
  const entry = details.value[pr.id];
  if (entry?.key !== detailKey(pr) || entry.loading) return { failed: false };
  return entry.error === undefined ? { detail: entry.detail, failed: false } : { failed: true };
}

/**
 * `pr` with what its loaded detail read later than the list: whether the merge queue holds it.
 * The list's `isInMergeQueue` is as old as the last poll, so a PR queued since (on GitHub, or by
 * auto-merge) still read "Ready to merge" on its card while the expanded card showed its place in the
 * queue. The card's chips take this instead.
 */
export function withDetailFacts(pr: PullRequest): PullRequest {
  const queue = detailOf(pr).detail?.mergeQueue;
  if (queue === undefined || (queue !== null) === (pr.inMergeQueue === true)) return pr;
  return { ...pr, inMergeQueue: queue !== null };
}

/** Opens or folds a card. On the full page it is the one shown beside the list: it never folds. */
export function toggleExpanded(id: string): void {
  if (wide.value) {
    expandedIds.value = [id];
    return;
  }
  const open = expandedIds.value;
  expandedIds.value = open.includes(id) ? open.filter((other) => other !== id) : [...open, id];
}

export function collapse(id: string): void {
  if (wide.value) return;
  expandedIds.value = expandedIds.value.filter((other) => other !== id);
}

// The full page has room for one: the last opened.
wide.subscribe((isWide) => {
  if (isWide) expandedIds.value = expandedIds.peek().slice(-1);
});

// Another account (or none) must not see what the previous one expanded.
onAccountChange(() => {
  expandedIds.value = [];
  details.value = {};
});

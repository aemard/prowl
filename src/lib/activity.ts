import type { PullRequest } from './model';

/** Useful observed activity, excluding polling dates and transient merge enrichment. */
export function activityKey(pr: PullRequest): string {
  return JSON.stringify([
    pr.updatedAt,
    pr.headSha,
    pr.title,
    pr.state,
    pr.isDraft,
    [
      pr.checks.state,
      pr.checks.total,
      pr.checks.passed,
      pr.checks.failed,
      pr.checks.pending,
      pr.checks.neutral,
    ],
    pr.reviews
      .slice()
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(({ id, state }) => [id, state]),
    pr.requestedReviewers.slice().sort(),
    pr.commentCount,
    pr.lastComment?.createdAt,
    pr.unresolvedThreads,
    pr.autoMerge?.method ?? null,
  ]);
}

/** What `activityKey` recorded when the user last saw a PR; null when it cannot be read. */
export function seenBefore(facts: string | undefined) {
  if (!facts) return null;
  try {
    const [, headSha, , , isDraft, checks, reviews, , commentCount, lastCommentAt] =
      JSON.parse(facts);
    return {
      headSha: String(headSha),
      isDraft: isDraft === true,
      checks: String(checks[0]),
      reviewIds: (reviews as unknown[][]).map(([id]) => String(id)),
      commentCount: Number(commentCount),
      lastCommentAt: typeof lastCommentAt === 'string' ? lastCommentAt : '',
    };
  } catch {
    return null; // Written by another version of Prowl.
  }
}

/**
 * GitHub GraphQL nodes -> `PullRequest` of `src/lib/model.ts`. The only place that reads raw
 * PR JSON. Enum values GitHub may add later map to safe defaults instead of leaking through.
 */
import type { MergeFacts } from '../mergeEligibility';
import type {
  CheckItemState,
  CheckSummary,
  Label,
  Mergeable,
  MergeMethod,
  MergeStateStatus,
  PullRequest,
  PullRequestState,
  ReviewDecision,
  ReviewState,
} from '../model';
import type {
  ClosedPullRequestNode,
  MergeStateNode,
  Nodes,
  PullRequestNode,
  RequestedReviewerNode,
  StateCount,
  TypedLogin,
} from './queries';
import { teamKey } from './teams';

/** GitHub's name for a deleted account. */
export const GHOST = 'ghost';
/** REST spells a bot's login `dependabot[bot]`; GraphQL gives `dependabot` and `__typename: Bot`. */
const BOT_SUFFIX = '[bot]';
/** An app account, by what GraphQL says it is (the suffix covers REST-shaped logins). */
const isBot = (author: TypedLogin) =>
  author.__typename === 'Bot' || author.login.endsWith(BOT_SUFFIX);
/** Used when a label color is not six hex digits. */
export const NEUTRAL_LABEL_COLOR = 'ededed';
const HEX_COLOR = /^[0-9a-f]{6}$/i;

const PR_STATES: readonly PullRequestState[] = ['open', 'closed', 'merged'];
const REVIEW_DECISIONS: readonly ReviewDecision[] = [
  'approved',
  'changes_requested',
  'review_required',
];
export const REVIEW_STATES: readonly ReviewState[] = [
  'approved',
  'changes_requested',
  'commented',
  'dismissed',
];
const MERGE_METHODS: readonly MergeMethod[] = ['merge', 'squash', 'rebase'];
/** `RepositoryPermission` levels that can merge a pull request. */
const CAN_MERGE = ['WRITE', 'MAINTAIN', 'ADMIN'];
const MERGEABLE: readonly Mergeable[] = ['mergeable', 'conflicting', 'unknown'];
const MERGE_STATE_STATUSES: readonly MergeStateStatus[] = [
  'clean',
  'blocked',
  'behind',
  'dirty',
  'draft',
  'has_hooks',
  'unstable',
  'unknown',
];

/** GitHub's upper-case enum value lower-cased when the model knows it, else `fallback`. */
export function pick<T extends string, F>(
  allowed: readonly T[],
  value: string | null,
  fallback: F,
): T | F {
  const lower = value?.toLowerCase() ?? '';
  return (allowed as readonly string[]).includes(lower) ? (lower as T) : fallback;
}

/** The nodes of a connection without the holes left by failed reads. */
export const present = <T>(connection: Nodes<T> | null): T[] =>
  (connection?.nodes ?? []).filter((node): node is T => node !== null);

/** A connection can be bounded without being empty or inaccessible. */
export function limitedConnections(
  connections: Record<string, Nodes<unknown> | null | undefined>,
): string[] {
  return Object.entries(connections)
    .filter(
      ([, connection]) =>
        connection?.pageInfo?.hasNextPage ||
        (connection?.totalCount !== undefined &&
          connection.totalCount > (connection.nodes?.length ?? 0)),
    )
    .map(([name]) => name);
}

/**
 * `CheckRunState`, `CheckStatusState` and `StatusState` (which share SUCCESS / FAILURE /
 * PENDING) -> bucket. Everything else is neutral: NEUTRAL, SKIPPED, CANCELLED, STALE, COMPLETED
 * and new values.
 */
export const BUCKET: Record<string, CheckItemState> = {
  SUCCESS: 'passed',
  FAILURE: 'failed',
  ERROR: 'failed',
  TIMED_OUT: 'failed',
  STARTUP_FAILURE: 'failed',
  ACTION_REQUIRED: 'failed',
  PENDING: 'pending',
  EXPECTED: 'pending',
  QUEUED: 'pending',
  IN_PROGRESS: 'pending',
  WAITING: 'pending',
  REQUESTED: 'pending',
};

/**
 * Pending states that mean the check executes now (or waits for a runner): `IN_PROGRESS` and
 * `QUEUED` check runs, `PENDING` commit statuses (a CI service reports one when it starts). A
 * `PENDING`, `WAITING` or `REQUESTED` check run (concurrency, a deployment review, a fork
 * workflow awaiting approval) and an `EXPECTED` status (a required check nothing reported yet)
 * wait on something that may never come.
 */
const RUNNING_RUNS = ['IN_PROGRESS', 'QUEUED'];
const RUNNING_STATUSES = ['PENDING'];

/**
 * Check run states (and check suite conclusions) that "Re-run failed" restarts. An
 * `ACTION_REQUIRED` run waits for someone, a commit status belongs to another service: neither can.
 */
export const RERUNNABLE: ReadonlySet<string> = new Set(['FAILURE', 'TIMED_OUT', 'STARTUP_FAILURE']);

/**
 * Summary of the head commit's checks, from the per-state counts. The state is derived from
 * the counts rather than read from `statusCheckRollup.state`, which reports a cancelled run
 * as a failure and changes when `contexts` is selected in the same query.
 */
function mapChecks(runs: StateCount[], statuses: StateCount[]): CheckSummary {
  const summary = { total: 0, passed: 0, failed: 0, pending: 0, neutral: 0 };
  let running = 0;
  const add = (counts: StateCount[], runningStates: string[]) => {
    for (const { state, count } of counts) {
      summary[BUCKET[state] ?? 'neutral'] += count;
      summary.total += count;
      if (runningStates.includes(state)) running += count;
    }
  };
  add(runs, RUNNING_RUNS);
  add(statuses, RUNNING_STATUSES);
  const rerunnable = runs.reduce(
    (sum, { state, count }) => sum + (RERUNNABLE.has(state) ? count : 0),
    0,
  );
  let state: CheckSummary['state'] = 'none';
  if (summary.failed > 0) state = 'failure';
  else if (summary.pending > 0) state = 'pending';
  else if (summary.total > 0) state = 'success';
  return { ...summary, state, running, rerunnable };
}

const mapLabel = ({ name, color }: { name: string; color: string }): Label => ({
  name,
  color: HEX_COLOR.test(color) ? color.toLowerCase() : NEUTRAL_LABEL_COLOR,
});

/** Merge facts of a node; what it does not carry is unknown (none, unknown, false). */
export function mapMergeState(node: Partial<MergeStateNode>): MergeFacts {
  return {
    reviewDecision:
      node.reviewDecision === null
        ? 'none'
        : pick(REVIEW_DECISIONS, node.reviewDecision ?? null, 'unknown'),
    mergeable: pick(MERGEABLE, node.mergeable ?? null, 'unknown'),
    mergeStateStatus: pick(MERGE_STATE_STATUSES, node.mergeStateStatus ?? null, 'unknown'),
    viewerCanUpdate: node.viewerCanUpdate === true,
    viewerCanMergeAsAdmin: node.viewerCanMergeAsAdmin === true,
    viewerCanEnableAutoMerge: node.viewerCanEnableAutoMerge === true,
    viewerCanDisableAutoMerge: node.viewerCanDisableAutoMerge === true,
  };
}

/**
 * When each reviewer still requested was last asked, from the request events: a user by login
 * (lowercase), a team by `teamKey`. Absent when the events were not read (older fixtures).
 */
function requestTimes(node: PullRequestNode): Pick<PullRequest, 'reviewRequestedAt'> {
  if (!node.reviewRequestEvents) return {};
  const key = (reviewer: RequestedReviewerNode) =>
    reviewer?.login
      ? reviewer.login.toLowerCase()
      : reviewer?.slug && reviewer.organization
        ? teamKey({ org: reviewer.organization.login, slug: reviewer.slug })
        : null;
  const requested = new Set(present(node.reviewRequests).map((r) => key(r.requestedReviewer)));
  const times: Record<string, string> = {};
  for (const { createdAt, requestedReviewer } of present(node.reviewRequestEvents)) {
    const reviewer = key(requestedReviewer);
    if (reviewer && requested.has(reviewer) && createdAt > (times[reviewer] ?? ''))
      times[reviewer] = createdAt;
  }
  return { reviewRequestedAt: times };
}

function mapConversation(node: PullRequestNode) {
  const comments = present(node.comments);
  const lastComment = comments.at(-1);
  const lastHuman = comments.findLast(({ author }) => !author || !isBot(author));
  return {
    reviews: present(node.latestReviews)
      .flatMap(({ id, state, submittedAt, author }) => {
        const mapped = pick(REVIEW_STATES, state, null);
        return mapped && submittedAt
          ? [
              {
                id,
                author: author?.login ?? GHOST,
                isBot: author ? isBot(author) : false,
                state: mapped,
                submittedAt,
              },
            ]
          : [];
      })
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    requestedReviewers: present(node.reviewRequests).flatMap(
      ({ requestedReviewer }) => requestedReviewer?.login ?? [],
    ),
    labels: present(node.labels).map(mapLabel),
    // ponytail: counts the first 100 threads; `incomplete` then names conversations and the card shows N+.
    unresolvedThreads: present(node.reviewThreads).filter(({ isResolved }) => !isResolved).length,
    commentCount: node.totalCommentsCount ?? 0,
    lastComment: lastComment
      ? {
          author: lastComment.author?.login ?? GHOST,
          isBot: lastComment.author ? isBot(lastComment.author) : false,
          createdAt: lastComment.createdAt,
        }
      : null,
    lastHumanComment: lastHuman
      ? { author: lastHuman.author?.login ?? GHOST, createdAt: lastHuman.createdAt }
      : null,
  };
}

/**
 * How many of the stack's pull requests are open and the lowest open position, when GitHub
 * listed every entry. An entry whose pull request the token cannot see counts as open.
 */
function openEntries(stack: NonNullable<NonNullable<PullRequestNode['stackEntry']>['stack']>) {
  const nodes = stack.entries?.nodes;
  if (!nodes || nodes.length !== stack.entries?.totalCount || nodes.some((node) => !node))
    return {};
  const open = nodes.flatMap((node) =>
    node && (node.pullRequest?.state ?? 'OPEN') === 'OPEN' ? [node.position] : [],
  );
  return open.length > 0 ? { open: open.length, bottom: Math.min(...open) } : { open: 0 };
}

/** GitHub's stack membership; nothing outside a stack. */
function mapStack({ stackEntry: entry }: PullRequestNode): Pick<PullRequest, 'stack'> {
  return entry?.stack
    ? {
        stack: {
          id: entry.stack.id,
          number: entry.stack.number,
          size: entry.stack.size,
          position: entry.position,
          base: entry.stack.baseRefName,
          ...openEntries(entry.stack),
        },
      }
    : {};
}

/** A search result; its merge facts are unknown until `mapMergeState` fills them in. */
export function mapPullRequest(node: PullRequestNode & Partial<MergeStateNode>): PullRequest {
  const { repository: repo } = node;
  const head = node.commits.nodes?.at(-1)?.commit;
  const contexts = head?.statusCheckRollup?.contexts;
  const allowed = [repo.mergeCommitAllowed, repo.squashMergeAllowed, repo.rebaseMergeAllowed];
  const incomplete = limitedConnections({
    reviews: node.latestReviews,
    'review requests': node.reviewRequests,
    conversations: node.reviewThreads,
  });
  return {
    ...(incomplete.length ? { incomplete } : {}),
    ...mapStack(node),
    id: node.id,
    number: node.number,
    title: node.title,
    url: node.url,
    repo: { owner: repo.owner.login, name: repo.name, nameWithOwner: repo.nameWithOwner },
    author: node.author && {
      login: node.author.login,
      avatarUrl: node.author.avatarUrl,
      isBot: isBot(node.author),
    },
    state: pick(PR_STATES, node.state, 'open'),
    isDraft: node.isDraft,
    headRefName: node.headRefName,
    baseRefName: node.baseRefName,
    headSha: node.headRefOid,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
    // A head commit that failed to load counts as the last activity: a read error alone never
    // hides a PR that something recently happened on.
    lastCommitAt: head?.committedDate ?? node.updatedAt,
    checks: mapChecks(
      contexts?.checkRunCountsByState ?? [],
      contexts?.statusContextCountsByState ?? [],
    ),
    ...mapMergeState(node),
    ...mapConversation(node),
    ...requestTimes(node),
    // A search result does not carry the ClosedEvent: closed PRs get their closer from
    // `mapClosedState`, merged ones from `mergedBy`.
    closedBy: node.mergedBy?.login ?? null,
    allowedMergeMethods: MERGE_METHODS.filter((_, index) => allowed[index]),
    defaultMergeMethod: pick(MERGE_METHODS, repo.viewerDefaultMergeMethod, 'merge'),
    viewerCanMerge: CAN_MERGE.includes(repo.viewerPermission ?? ''),
    autoMergeAllowed: repo.autoMergeAllowed === true,
    autoMerge: node.autoMergeRequest
      ? {
          method: pick(MERGE_METHODS, node.autoMergeRequest.mergeMethod, 'merge'),
          enabledBy: node.autoMergeRequest.enabledBy?.login ?? null,
        }
      : null,
    inMergeQueue: node.isInMergeQueue === true,
  };
}

/**
 * Applies the final state of a PR that left every section (`ProwlNodes`) to its last known
 * copy. Returns null while it is still open: it only stopped matching the searches.
 */
export function mapClosedState(pr: PullRequest, node: ClosedPullRequestNode): PullRequest | null {
  const state = node.merged ? 'merged' : pick(PR_STATES, node.state, 'open');
  if (state === 'open') return null;
  const closer = present(node.timelineItems).at(-1)?.actor?.login;
  return {
    ...pr,
    state,
    updatedAt: node.updatedAt,
    closedBy: node.mergedBy?.login ?? closer ?? null,
  };
}

/**
 * Builders for GitHub-shaped GraphQL data (PR nodes, search and nodes responses, viewer),
 * shared by unit tests and the E2E mock: `github.onGraphQL('ProwlSearch', (vars) =>
 * searchResponse(prs, vars))`. Defaults describe one open, mergeable PR with passing checks.
 */
import type {
  CheckRunNode,
  DetailData,
  DetailPullRequestNode,
  StatusContextNode,
} from '../../src/lib/github/detailQuery';
import type {
  ClosedPullRequestNode,
  MergeStateData,
  MergeStateNode,
  NodesData,
  PullRequestNode,
  SearchData,
  StateCount,
} from '../../src/lib/github/queries';
import { graphqlRateLimit } from './http';

const WEB = 'https://github.com';
const AVATAR = 'https://avatars.githubusercontent.com/u/583231?s=64&v=4';
/**
 * Default `committedDate`: when the tests started, in GitHub's format. Fixed dates would make
 * every default PR "no commit for 20 days" (hidden) on later runs; set it to test staleness.
 */
export const RECENT_COMMIT = new Date().toISOString().replace(/\.\d+Z$/, 'Z');

export { viewerNode } from './viewer';

/** The node id GitHub would give PR `number` of `nameWithOwner` (stable per pair). */
export const prId = (number: number, nameWithOwner = 'acme/widgets') =>
  `PR_${nameWithOwner.replace('/', '_')}_${number}`;

export function repositoryNode(nameWithOwner = 'acme/widgets', overrides = {}) {
  const [owner = '', name = ''] = nameWithOwner.split('/');
  return {
    name,
    nameWithOwner,
    owner: { login: owner },
    mergeCommitAllowed: true,
    squashMergeAllowed: true,
    rebaseMergeAllowed: false,
    viewerDefaultMergeMethod: 'MERGE',
    viewerPermission: 'WRITE',
    autoMergeAllowed: false,
    ...overrides,
  };
}

/**
 * `commits(last: 1)` whose head commit has these check-run and status counts (null: none) and
 * was committed at `committedDate`.
 */
export function headCommit(
  checkRuns: Record<string, number> | null = { SUCCESS: 2 },
  statuses: Record<string, number> = {},
  committedDate = RECENT_COMMIT,
): PullRequestNode['commits'] {
  const counts = (byState: Record<string, number>): StateCount[] =>
    Object.entries(byState).map(([state, count]) => ({ state, count }));
  return {
    nodes: [
      {
        commit: {
          committedDate,
          statusCheckRollup: checkRuns && {
            contexts: {
              checkRunCountsByState: counts(checkRuns),
              statusContextCountsByState: counts(statuses),
            },
          },
        },
      },
    ],
  };
}

export function reviewNode(
  login: string | null,
  state = 'APPROVED',
  submittedAt: string | null = '2026-10-05T10:00:00Z',
) {
  return {
    id: `PRR_${login ?? 'ghost'}_${state}_${submittedAt ?? 'pending'}`,
    state,
    submittedAt,
    author: login === null ? null : { __typename: 'User', login },
  };
}

/** A PR as GitHub knows it, `ProwlSearch` plus `ProwlMergeState`. */
export type FullPullRequestNode = PullRequestNode & MergeStateNode;

/**
 * A PR with what `ProwlSearch` and `ProwlMergeState` select; mocks answer both from it (see
 * `mergeStateResponse`). `repository` is an `owner/name` shortcut.
 */
export function prNode(
  overrides: Partial<Omit<FullPullRequestNode, 'repository'>> & { repository?: string } = {},
): FullPullRequestNode {
  const { repository = 'acme/widgets', ...fields } = overrides;
  const number = fields.number ?? 1;
  return {
    id: prId(number, repository),
    number,
    title: `Improve widget ${number}`,
    url: `${WEB}/${repository}/pull/${number}`,
    state: 'OPEN',
    isDraft: false,
    headRefName: `feature-${number}`,
    baseRefName: 'main',
    headRefOid: 'a'.repeat(40),
    createdAt: '2026-10-01T09:00:00Z',
    updatedAt: '2026-10-05T12:00:00Z',
    author: { __typename: 'User', login: 'octocat', avatarUrl: AVATAR },
    mergedBy: null,
    repository: repositoryNode(repository),
    reviewDecision: 'REVIEW_REQUIRED',
    mergeable: 'MERGEABLE',
    mergeStateStatus: 'BLOCKED',
    viewerCanUpdate: true,
    viewerCanMergeAsAdmin: false,
    viewerCanEnableAutoMerge: true,
    viewerCanDisableAutoMerge: true,
    autoMergeRequest: null,
    isInMergeQueue: false,
    totalCommentsCount: 0,
    labels: { nodes: [] },
    latestReviews: { nodes: [] },
    reviewRequests: { nodes: [] },
    reviewThreads: { nodes: [] },
    comments: { nodes: [] },
    commits: headCommit(),
    ...fields,
  };
}

/** What `ProwlSearch` selects of `node`: no merge facts, which only `ProwlMergeState` reads. */
export function searchNode(node: FullPullRequestNode): PullRequestNode {
  const {
    reviewDecision: _decision,
    mergeable: _mergeable,
    mergeStateStatus: _status,
    viewerCanUpdate: _update,
    viewerCanMergeAsAdmin: _admin,
    viewerCanEnableAutoMerge: _enable,
    viewerCanDisableAutoMerge: _disable,
    ...search
  } = node;
  return search;
}

/**
 * The `data` of a `ProwlSearch` page over `nodes`, paginated by `first` / `after` the way
 * GitHub does (opaque cursors, here the index of the next node).
 */
export function searchResponse(
  nodes: SearchData['search']['nodes'],
  { first = 50, after = null }: { first?: unknown; after?: unknown } = {},
  rateLimit = graphqlRateLimit(),
): SearchData {
  const all = nodes ?? [];
  const start = typeof after === 'string' ? Number(after) : 0;
  const end = start + Number(first);
  return {
    search: {
      issueCount: all.length,
      pageInfo: { hasNextPage: end < all.length, endCursor: all.length ? String(end) : null },
      nodes: all.slice(start, end),
    },
    rateLimit,
  };
}

/**
 * `searchResponse` as GitHub answers each section: the "Created by me" search (`author:@me`)
 * finds `nodes`, every other search finds nothing, so a test sees what one section tells another.
 */
export function authoredSearch(
  variables: { query?: unknown; first?: unknown; after?: unknown },
  nodes: SearchData['search']['nodes'],
): SearchData {
  const authored = typeof variables.query === 'string' && variables.query.includes(' author:@me');
  return searchResponse(authored ? nodes : [], variables);
}

/** The `data` of `ProwlMergeState` for `ids`: the facts of the matching node of `nodes`, or null. */
export function mergeStateResponse(
  ids: unknown,
  nodes: readonly (FullPullRequestNode | null)[],
  rateLimit = graphqlRateLimit(),
): MergeStateData {
  const byId = new Map(nodes.flatMap((node) => (node ? [[node.id, node]] : [])));
  return {
    nodes: (Array.isArray(ids) ? ids : []).map((id) => {
      const node = byId.get(String(id));
      return node
        ? {
            id: node.id,
            headRefOid: node.headRefOid,
            reviewDecision: node.reviewDecision,
            mergeable: node.mergeable,
            mergeStateStatus: node.mergeStateStatus,
            viewerCanUpdate: node.viewerCanUpdate,
            viewerCanMergeAsAdmin: node.viewerCanMergeAsAdmin,
            viewerCanEnableAutoMerge: node.viewerCanEnableAutoMerge,
            viewerCanDisableAutoMerge: node.viewerCanDisableAutoMerge,
          }
        : null;
    }),
    rateLimit,
  };
}

/** A merged (`by` set) or closed PR as `ProwlNodes` returns it. */
export function closedNode(
  id: string,
  {
    state = 'MERGED',
    by = 'octocat',
    updatedAt = '2026-10-06T08:00:00Z',
  }: { state?: string; by?: string | null; updatedAt?: string } = {},
): ClosedPullRequestNode {
  const merged = state === 'MERGED';
  return {
    id,
    state,
    merged,
    updatedAt,
    mergedBy: merged && by ? { login: by } : null,
    timelineItems: { nodes: state === 'OPEN' ? [] : [{ actor: by ? { login: by } : null }] },
  };
}

/** The `data` of `ProwlNodes` for `ids`: the matching node, or null (deleted PR). */
export function nodesResponse(
  ids: unknown,
  nodes: NodesData['nodes'],
  rateLimit = graphqlRateLimit(),
): NodesData {
  const byId = new Map(nodes.map((node) => [node?.id, node]));
  return {
    nodes: (Array.isArray(ids) ? ids : []).map((id) => byId.get(id) ?? null),
    rateLimit,
  };
}

/** States of a check run that is still going; any other `CheckRunState` is a conclusion. */
const RUNNING = ['PENDING', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'];

/** A check run as `ProwlPullRequestDetail` returns it, from a `CheckRunState` name. */
export function checkRunNode(
  name: string,
  state = 'SUCCESS',
  overrides: Partial<CheckRunNode> = {},
): CheckRunNode {
  const running = RUNNING.includes(state);
  return {
    __typename: 'CheckRun',
    name,
    status: running ? state : 'COMPLETED',
    conclusion: running ? null : state,
    detailsUrl: `${WEB}/acme/widgets/actions/runs/1/job/${encodeURIComponent(name)}`,
    isRequired: false,
    ...overrides,
  };
}

/** A commit status (a third-party CI) as `ProwlPullRequestDetail` returns it. */
export function statusContextNode(
  context: string,
  state = 'SUCCESS',
  overrides: Partial<StatusContextNode> = {},
): StatusContextNode {
  return {
    __typename: 'StatusContext',
    context,
    state,
    targetUrl: `${WEB}/acme/widgets/status/${encodeURIComponent(context)}`,
    isRequired: false,
    ...overrides,
  };
}

/** `latestReviews` entry with the avatar the detail query selects. */
export function detailReview(login: string | null, state = 'APPROVED') {
  return { state, author: login === null ? null : { login, avatarUrl: AVATAR } };
}

/** A review requested from a team, for the permission-safe team search variant. */
export const requestedTeam = (key: string) => {
  const [org = '', slug = ''] = key.split('/');
  return { requestedReviewer: { slug, organization: { login: org } } };
};

/** `reviewRequests` entry for a user (`{}` instead for a team, which is not selected). */
export function requestedReviewer(login: string | null) {
  return { requestedReviewer: login === null ? {} : { login, avatarUrl: AVATAR } };
}

/** A review asked of `login` at `at`: the pending request and its `ReviewRequestedEvent`. */
export const reviewAsked = (login: string, at: string) => ({
  reviewRequests: { nodes: [requestedReviewer(login)] },
  reviewRequestEvents: { nodes: [{ createdAt: at, requestedReviewer: { login } }] },
});

/**
 * The PR node of `ProwlPullRequestDetail`: one page of `checks` (`pageSize` per page from the
 * `after` cursor, the index of the next one, like `searchResponse`) and any field overridden.
 * Defaults: a protected base branch asking for one approval, nobody reviewing yet.
 */
export function detailNode({
  checks = [],
  after = null,
  pageSize = 100,
  ...fields
}: Partial<DetailPullRequestNode> & {
  checks?: (CheckRunNode | StatusContextNode | null)[];
  after?: unknown;
  pageSize?: number;
} = {}): DetailPullRequestNode {
  const start = typeof after === 'string' ? Number(after) : 0;
  const end = start + pageSize;
  return {
    latestReviews: { nodes: [] },
    reviewRequests: { nodes: [] },
    baseRef: {
      branchProtectionRule: {
        requiredApprovingReviewCount: 1,
        requiresConversationResolution: false,
      },
    },
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              contexts: {
                totalCount: checks.length,
                pageInfo: { hasNextPage: end < checks.length, endCursor: String(end) },
                nodes: checks.slice(start, end),
              },
            },
          },
        },
      ],
    },
    ...fields,
  };
}

/** The `data` of `ProwlPullRequestDetail`; null node = a PR that is gone. */
export function detailResponse(
  node: DetailData['node'],
  rateLimit = graphqlRateLimit(),
): DetailData {
  return { node, rateLimit };
}

export { teamJson, userTeamsPage } from './teams';

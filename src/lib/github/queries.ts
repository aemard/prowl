/**
 * GraphQL reads of the poller and the response shapes they return. Every operation is named:
 * the E2E mock dispatches on the name. Enum values are typed as `string` because GitHub adds
 * values over time; `mapPullRequest.ts` maps unknown ones to safe defaults.
 *
 * What each read costs is worked out once, in docs/architecture.md ("Query cost"): update it
 * there when a connection is added or removed. Lists use counts (`checkRunCountsByState`)
 * instead of check nodes, so the page stays light whatever the number of checks.
 *
 * Points are not the limit, GitHub's 10 s execution time is: `mergeStateStatus` and
 * `reviewDecision` take about half a second per PR on busy repositories (branch rules are
 * evaluated each time), so they live in `ProwlMergeState`, asked for few PRs at a time.
 */
import { RATE_LIMIT_FIELDS } from './rateLimit';

/**
 * Issue comments read per PR, for `lastHumanComment`: CI and coverage bots comment after every
 * push, so a person's question needs room behind them. Free (`Query cost`, architecture.md).
 * ponytail: a person's comment followed by this many bot comments reads as none.
 */
export const COMMENTS_READ = 20;

/**
 * Review request events read per PR, for when the viewer's (or their team's) review was asked
 * (`PullRequest.reviewRequestedAt`); free like `COMMENTS_READ`. ponytail: a request followed by
 * this many requests of others reads as unknown, and the turn falls back on the last push.
 */
const REQUEST_EVENTS_READ = 20;

/** Entries read per stack: a longer stack's open bottom is not known (`PullRequest.stack.bottom`). */
const STACK_ENTRIES = 20;

/**
 * GitHub stacks are recent: should GitHub rename or drop the field, `withoutStacks` lets the
 * searches go on without it (`fetchSearch.ts`) instead of failing every section. The entries'
 * states say where the open part of the stack starts, whatever Prowl's sections hold.
 */
const STACK_ENTRY = `stackEntry { position stack { id number size baseRefName
  entries(first: ${STACK_ENTRIES}) { totalCount nodes { position pullRequest { state } } } } }`;

/**
 * One page of a section's search, without the merge facts of `MERGE_STATE_QUERY`. Team reviewers
 * are left out on purpose: every `Team` field needs the `read:org` scope, and selecting one fails
 * the whole query for a `repo`-only token.
 */
export const SEARCH_QUERY = /* GraphQL */ `
query ProwlSearch($query: String!, $first: Int!, $after: String) {
  search(query: $query, type: ISSUE, first: $first, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        id
        number
        title
        url
        state
        isDraft
        headRefName
        baseRefName
        headRefOid
        createdAt
        updatedAt
        author { __typename login avatarUrl(size: 64) }
        mergedBy { login }
        repository {
          name
          nameWithOwner
          owner { login }
          mergeCommitAllowed
          squashMergeAllowed
          rebaseMergeAllowed
          viewerDefaultMergeMethod
          viewerPermission
          autoMergeAllowed
        }
        autoMergeRequest { mergeMethod enabledBy { login } }
        isInMergeQueue
        totalCommentsCount
        labels(first: 20) { nodes { name color } }
        latestReviews(first: 20) { totalCount pageInfo { hasNextPage } nodes { id state submittedAt author { __typename login } } }
        reviewRequests(first: 20) {
          totalCount pageInfo { hasNextPage }
          nodes {
            requestedReviewer {
              ... on User { login }
              ... on Bot { login }
              ... on Mannequin { login }
            }
          }
        }
        reviewRequestEvents: timelineItems(itemTypes: [REVIEW_REQUESTED_EVENT], last: ${REQUEST_EVENTS_READ}) {
          nodes { ... on ReviewRequestedEvent { createdAt requestedReviewer { ... on User { login } } } }
        }
        reviewThreads(first: 100) { totalCount pageInfo { hasNextPage } nodes { isResolved } }
        ${STACK_ENTRY}
        comments(last: ${COMMENTS_READ}) { nodes { createdAt author { __typename login } } }
        commits(last: 1) {
          nodes {
            commit {
              committedDate
              statusCheckRollup {
                contexts {
                  checkRunCountsByState { state count }
                  statusContextCountsByState { state count }
                }
              }
            }
          }
        }
      }
    }
  }
  ${RATE_LIMIT_FIELDS}
}`;

/**
 * Team fields are isolated: repo-only tokens must still load all other sections. Both the review
 * requests and their events name teams here.
 */
export const TEAM_SEARCH_QUERY = SEARCH_QUERY.replaceAll(
  '... on User { login }',
  '... on User { login } ... on Team { slug organization { login } }',
);

/** `query` without its stack selection: pull requests then read as outside any stack. */
export const withoutStacks = (query: string) => query.replace(STACK_ENTRY, '');

/** The merge facts of open PRs: what GitHub computes per PR on every read (see the top). */
export const MERGE_STATE_QUERY = /* GraphQL */ `
query ProwlMergeState($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest {
      id
      headRefOid
      reviewDecision
      mergeable
      mergeStateStatus
      viewerCanUpdate
      viewerCanMergeAsAdmin
      viewerCanEnableAutoMerge
      viewerCanDisableAutoMerge
    }
  }
  ${RATE_LIMIT_FIELDS}
}`;

/** Final state of PRs that left every section: merged or closed, and by whom. */
export const NODES_QUERY = /* GraphQL */ `
query ProwlNodes($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest {
      id
      state
      merged
      updatedAt
      mergedBy { login }
      timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) {
        nodes { ... on ClosedEvent { actor { login } } }
      }
    }
  }
  ${RATE_LIMIT_FIELDS}
}`;

/** A connection as selected here: only `nodes`, whose entries are null where a read failed. */
export interface Nodes<T> {
  totalCount?: number;
  pageInfo?: { hasNextPage: boolean };
  nodes: (T | null)[] | null;
}

export interface Login {
  login: string;
}

/** An `Actor` with its GraphQL type: `Bot` for an app account (Copilot, CodeRabbit, Dependabot). */
export interface TypedLogin extends Login {
  __typename: string;
}

export interface StateCount {
  state: string;
  count: number;
}

/** A `RequestedReviewer` as selected: `{}` for a team outside `TEAM_SEARCH_QUERY`. */
export type RequestedReviewerNode =
  | (Partial<Login> & { slug?: string; organization?: Login | null })
  | null;

export interface PullRequestNode {
  id: string;
  number: number;
  title: string;
  url: string;
  state: string;
  isDraft: boolean;
  headRefName: string;
  baseRefName: string;
  headRefOid: string;
  createdAt: string;
  updatedAt: string;
  author: (TypedLogin & { avatarUrl: string }) | null;
  mergedBy: Login | null;
  repository: {
    name: string;
    nameWithOwner: string;
    owner: Login;
    mergeCommitAllowed: boolean;
    squashMergeAllowed: boolean;
    rebaseMergeAllowed: boolean;
    /** `PullRequestMergeMethod`. */
    viewerDefaultMergeMethod: string;
    /** `RepositoryPermission`; null for a GitHub App. */
    viewerPermission: string | null;
    autoMergeAllowed: boolean;
  };
  /** Null while auto-merge is off. */
  autoMergeRequest: { mergeMethod: string; enabledBy: Login | null } | null;
  /** Absent in older fixtures. */
  isInMergeQueue?: boolean;
  totalCommentsCount: number | null;
  labels: Nodes<{ name: string; color: string }> | null;
  latestReviews: Nodes<{
    id: string;
    state: string;
    submittedAt: string | null;
    author: TypedLogin | null;
  }> | null;
  /** `{}` for a team (not selected, see `SEARCH_QUERY`). */
  reviewRequests: Nodes<{
    requestedReviewer: RequestedReviewerNode;
  }> | null;
  /** `ReviewRequestedEvent`s, oldest first; a team names itself only in `TEAM_SEARCH_QUERY`. Absent in older fixtures. */
  reviewRequestEvents?: Nodes<{
    createdAt: string;
    requestedReviewer: RequestedReviewerNode;
  }>;
  reviewThreads: Nodes<{ isResolved: boolean }>;
  /** Null outside a GitHub stack; absent in older fixtures. */
  stackEntry?: {
    position: number;
    stack: {
      id: string;
      number: number;
      size: number;
      baseRefName: string;
      /** Absent in older fixtures. */
      entries?: {
        totalCount: number;
        nodes: ({ position: number; pullRequest: { state: string } | null } | null)[] | null;
      };
    } | null;
  } | null;
  comments: Nodes<{ createdAt: string; author: TypedLogin | null }>;
  commits: Nodes<{
    commit: {
      /** Committer date (set by git, renewed by a rebase or amend). */
      committedDate: string;
      statusCheckRollup: {
        contexts: {
          checkRunCountsByState: StateCount[] | null;
          statusContextCountsByState: StateCount[] | null;
        };
      } | null;
    };
  }>;
}

export interface MergeStateNode {
  id: string;
  headRefOid: string;
  reviewDecision: string | null;
  mergeable: string;
  mergeStateStatus: string;
  viewerCanUpdate: boolean;
  viewerCanMergeAsAdmin: boolean;
  viewerCanEnableAutoMerge: boolean;
  viewerCanDisableAutoMerge: boolean;
}

export interface MergeStateData {
  /** Same order as the ids; null for a deleted or inaccessible PR. */
  nodes: (MergeStateNode | Record<string, never> | null)[] | null;
  rateLimit: GraphQLRateLimit | null;
}

export interface GraphQLRateLimit {
  limit: number;
  remaining: number;
  resetAt: string;
  cost: number;
}

export interface SearchData {
  search: {
    issueCount?: number;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    /** Null where a read failed (an org that requires SAML); `{}` for a non-PR result. */
    nodes: (PullRequestNode | Record<string, never> | null)[] | null;
  };
  rateLimit: GraphQLRateLimit | null;
}

export interface ClosedPullRequestNode {
  id: string;
  state: string;
  merged: boolean;
  updatedAt: string;
  mergedBy: Login | null;
  timelineItems: Nodes<{ actor: Login | null }>;
}

export interface NodesData {
  /** Same order as the ids; null for a deleted or inaccessible PR. */
  nodes: (ClosedPullRequestNode | Record<string, never> | null)[];
  rateLimit: GraphQLRateLimit | null;
}

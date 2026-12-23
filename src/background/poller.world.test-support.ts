/**
 * A simulated GitHub for the poll property tests (`poller.properties.test.ts`): pull requests that
 * change between polls, answered as GitHub does (sections by search, final states by `ProwlNodes`,
 * merge facts by `ProwlMergeState`, computed late after a push), with a network failure or a
 * worker stop injected at a chosen request of a poll. It also keeps what the properties check
 * against: whether a PR is listed (`version`), and how often it turned ready or its CI concluded.
 */
import {
  closedNode,
  type FullPullRequestNode,
  headCommit,
  mergeStateResponse,
  nodesResponse,
  prId,
  prNode,
  requestedReviewer,
  searchNode,
  searchResponse,
} from '../../tests/fixtures/github';
import { jsonResponse } from '../../tests/fixtures/http';
import { CHECKS, github, NOW } from './poller.test-support';

export const VIEWER = 'octocat';
export const OTHERS = ['hubot', 'monalisa'] as const;
/** An app account: it comments and reviews like a person, but its comments are never news. */
export const BOT = 'codecov';
const AVATAR = 'https://avatars.githubusercontent.com/u/1?v=4';

type Checks = 'success' | 'failure' | 'pending';
type ReviewState = 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED';
interface Review {
  id: string;
  author: string;
  state: ReviewState;
  submittedAt: string;
}

export interface WorldPr {
  id: string;
  number: number;
  author: string;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  closer: string | null;
  createdAt: string;
  updatedAt: string;
  pushedAt: string;
  head: number;
  checks: Checks;
  /** The latest review of each reviewer, as `latestReviews` lists them. */
  reviews: Review[];
  comments: { author: string; createdAt: string }[];
  /** A review is asked of the viewer: someone else's PR is then in "Review requested". */
  requested: boolean;
  /** When the viewer's review was last asked (a `ReviewRequestedEvent`); GitHub keeps it after. */
  requestedAt: string | null;
  /** GitHub is still computing mergeability (after a push): the next merge read says unknown. */
  computing: boolean;
  /** Bumped whenever the PR starts or stops being listed: a card's presence belongs to one. */
  version: number;
  /** Counted once tracking starts (after the baseline poll). */
  becameReady: number;
  failed: number;
  passed: number;
}

export interface InitialPr {
  author: string;
  requested: boolean;
  checks: Checks;
  approved: boolean;
}

export type Mutation =
  | { kind: 'arrive'; author: string }
  | { kind: 'end'; pr: number; merged: boolean; by: string }
  | { kind: 'ci'; pr: number; to: Checks }
  | { kind: 'comment'; pr: number; by: string }
  | { kind: 'review'; pr: number; by: string; state: ReviewState }
  | { kind: 'push'; pr: number }
  | { kind: 'request'; pr: number; on: boolean }
  | { kind: 'ready'; pr: number }
  /** The base branch moved on: GitHub computes mergeability again, the PR's data unchanged. */
  | { kind: 'base'; pr: number };

/** What goes wrong in a poll: request `at` fails (`network`) or never answers (`stop`). */
export type Fault = { kind: 'none' } | { kind: 'network' | 'stop'; at: number };

/** GitHub's time format. */
export const gh = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

const decision = (pr: WorldPr) =>
  pr.reviews.some((r) => r.state === 'CHANGES_REQUESTED')
    ? 'CHANGES_REQUESTED'
    : pr.reviews.some((r) => r.state === 'APPROVED')
      ? 'APPROVED'
      : 'REVIEW_REQUIRED';

/** Even PRs have no required check: failing checks leave them mergeable (`UNSTABLE`). */
const optionalChecks = (pr: WorldPr) => pr.number % 2 === 0;

/** GitHub's verdict once computed: clean, unstable (failing optional checks) or blocked. */
const verdict = (pr: WorldPr) => {
  if (decision(pr) !== 'APPROVED') return 'BLOCKED';
  if (pr.checks === 'success') return 'CLEAN';
  return pr.checks === 'failure' && optionalChecks(pr) ? 'UNSTABLE' : 'BLOCKED';
};

/** Open and let through by GitHub's verdict: it would merge it once computed. */
export const isReady = (pr: WorldPr) => pr.state === 'OPEN' && verdict(pr) !== 'BLOCKED';

/** The viewer asked for changes and a push followed: theirs to review again, asked or not. */
const toReviewAgain = (pr: WorldPr) =>
  pr.reviews.some(
    (r) => r.author === VIEWER && r.state === 'CHANGES_REQUESTED' && pr.pushedAt > r.submittedAt,
  );

/** In a default section: "Created by me", or "Review requested" for someone else's. */
export const isListed = (pr: WorldPr) =>
  pr.state === 'OPEN' && (pr.author === VIEWER || pr.requested || toReviewAgain(pr));

const user = (login: string) => ({ __typename: login === BOT ? 'Bot' : 'User', login });

export class World {
  readonly prs: WorldPr[] = [];
  tracking = false;
  private requests = 0;
  private fault: Fault = { kind: 'none' };
  private reviewIds = 0;
  private onStop = () => {};
  /** Settles when a request of the armed poll never answers: the worker stopped mid-poll. */
  stopped: Promise<void> = Promise.resolve();

  constructor(initial: InitialPr[]) {
    initial.forEach((spec, index) => {
      const pr = this.add(
        spec.author,
        spec.requested,
        spec.checks,
        gh(NOW - (60 - index) * 60_000),
      );
      if (spec.approved) this.approve(pr, pr.updatedAt);
    });
  }

  /** Stubs `fetch` as this GitHub; every GraphQL request counts towards the armed fault. */
  stub() {
    github(
      (query, variables = {}) =>
        this.request(() =>
          query === undefined ? this.nodes(variables.ids) : this.search(query, variables),
        ),
      undefined,
      (ids) => this.request(() => jsonResponse({ data: this.mergeState(ids) })),
    );
  }

  /** The next poll meets `fault`, counting its requests from 0. */
  arm(fault: Fault) {
    this.requests = 0;
    this.fault = fault;
    this.stopped = new Promise((resolve) => {
      this.onStop = resolve;
    });
  }

  private request<T>(answer: () => T): Promise<T> {
    const index = this.requests++;
    if (this.fault.kind !== 'none' && index === this.fault.at) {
      if (this.fault.kind === 'network') return Promise.reject(new TypeError('Failed to fetch'));
      this.onStop();
      return new Promise(() => {});
    }
    return Promise.resolve(answer());
  }

  private search(query: string, variables: Record<string, unknown>) {
    const found = this.prs
      .filter(isListed)
      .filter((pr) =>
        query.includes(' author:@me')
          ? pr.author === VIEWER
          : pr.author !== VIEWER &&
            (query.includes('reviewed-by:@me')
              ? pr.reviews.some((r) => r.author === VIEWER)
              : query.includes('user-review-requested:@me') && pr.requested),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return searchResponse(
      found.map((pr) => searchNode(this.node(pr))),
      variables,
    );
  }

  private nodes(ids: unknown) {
    return nodesResponse(
      ids,
      this.prs.map((pr) =>
        closedNode(pr.id, { state: pr.state, by: pr.closer, updatedAt: pr.updatedAt }),
      ),
    );
  }

  private mergeState(ids: string[]) {
    const read = this.prs.filter((pr) => ids.includes(pr.id));
    const data = mergeStateResponse(
      ids,
      read.map((pr) => this.node(pr)),
    );
    for (const pr of read) pr.computing = false;
    return data;
  }

  node(pr: WorldPr): FullPullRequestNode {
    return prNode({
      number: pr.number,
      author: { ...user(pr.author), avatarUrl: AVATAR },
      state: pr.state,
      mergedBy: pr.state === 'MERGED' && pr.closer ? { login: pr.closer } : null,
      headRefOid: `${String(pr.number).padStart(8, '0')}${String(pr.head).padStart(32, '0')}`,
      createdAt: pr.createdAt,
      updatedAt: pr.updatedAt,
      reviewDecision: decision(pr),
      mergeable: pr.computing ? 'UNKNOWN' : 'MERGEABLE',
      mergeStateStatus: pr.computing ? 'UNKNOWN' : verdict(pr),
      totalCommentsCount: pr.comments.length,
      comments: {
        nodes: pr.comments.map((c) => ({ createdAt: c.createdAt, author: user(c.author) })),
      },
      latestReviews: {
        nodes: pr.reviews.map(({ author, ...review }) => ({ ...review, author: user(author) })),
      },
      reviewRequests: { nodes: pr.requested ? [requestedReviewer(VIEWER)] : [] },
      reviewRequestEvents: {
        nodes: pr.requestedAt
          ? [{ createdAt: pr.requestedAt, requestedReviewer: { login: VIEWER } }]
          : [],
      },
      commits: headCommit(CHECKS[pr.checks], {}, pr.pushedAt),
    });
  }

  private add(author: string, requested: boolean, checks: Checks, at: string): WorldPr {
    const number = this.prs.length + 1;
    const pr: WorldPr = {
      id: prId(number),
      number,
      author,
      state: 'OPEN',
      closer: null,
      createdAt: at,
      updatedAt: at,
      pushedAt: at,
      head: 0,
      checks,
      reviews: [],
      comments: [],
      requested: author !== VIEWER && requested,
      requestedAt: author !== VIEWER && requested ? at : null,
      computing: false,
      version: 0,
      becameReady: 0,
      failed: 0,
      passed: 0,
    };
    this.prs.push(pr);
    return pr;
  }

  private review(pr: WorldPr, by: string, state: ReviewState, at: string) {
    const review = { id: `PRR_${++this.reviewIds}`, author: by, state, submittedAt: at };
    pr.reviews = [...pr.reviews.filter((r) => r.author !== by), review];
    // GitHub drops the request once the viewer reviews.
    if (by === VIEWER) pr.requested = false;
  }

  /** An approval by someone who did not write `pr`. */
  private approve(pr: WorldPr, at: string) {
    this.review(pr, OTHERS[pr.author === OTHERS[1] ? 0 : 1], 'APPROVED', at);
  }

  /**
   * Applies `mutation` at GitHub time `at` to an open PR (`pr` picks one, modulo their count).
   * Returns the PR it changed, or undefined when GitHub would refuse or ignore it.
   */
  apply(mutation: Mutation, at: string): WorldPr | undefined {
    const open = this.prs.filter((pr) => pr.state === 'OPEN');
    const pr = mutation.kind === 'arrive' ? undefined : open[mutation.pr % open.length];
    if (mutation.kind !== 'arrive' && !pr) return undefined;
    const before = pr && { listed: isListed(pr), ready: isReady(pr), checks: pr.checks };
    const changed =
      mutation.kind === 'arrive' ? this.arrive(mutation, at) : pr && this.change(pr, mutation, at);
    if (!changed) return undefined;
    if (before && before.listed !== isListed(changed)) changed.version++;
    if (this.tracking && !before?.ready && isReady(changed)) changed.becameReady++;
    if (this.tracking && before?.checks !== changed.checks) {
      if (changed.checks === 'failure') changed.failed++;
      if (changed.checks === 'success') changed.passed++;
    }
    return changed;
  }

  private arrive({ author }: { author: string }, at: string) {
    return this.add(author, true, 'pending', at);
  }

  private change(pr: WorldPr, mutation: Exclude<Mutation, { kind: 'arrive' }>, at: string) {
    switch (mutation.kind) {
      case 'end':
        pr.state = mutation.merged ? 'MERGED' : 'CLOSED';
        pr.closer = mutation.by;
        break;
      case 'ci':
        // A check run concluding does not touch the PR's `updatedAt`.
        if (pr.checks === mutation.to) return undefined;
        pr.checks = mutation.to;
        return pr;
      case 'comment':
        pr.comments.push({ author: mutation.by, createdAt: at });
        break;
      case 'review':
        if (mutation.by === pr.author) return undefined;
        this.review(pr, mutation.by, mutation.state, at);
        break;
      case 'push':
        Object.assign(pr, { head: pr.head + 1, pushedAt: at, checks: 'pending', computing: true });
        break;
      case 'request':
        if (pr.author === VIEWER || pr.requested === mutation.on) return undefined;
        pr.requested = mutation.on;
        if (mutation.on) pr.requestedAt = at;
        break;
      case 'base':
        pr.computing = true;
        return pr;
      case 'ready':
        this.approve(pr, at);
        pr.checks = 'success';
        break;
    }
    pr.updatedAt = at;
    return pr;
  }
}

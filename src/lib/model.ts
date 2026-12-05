/**
 * Prowl domain model. This is the contract shared by the service worker, the side panel,
 * the GitHub layer and the diff engine. GitHub-specific shapes stay inside src/lib/github;
 * everything else depends only on these types.
 */
import type { MergeFacts } from './mergeEligibility';
import type { TurnReason } from './modelSettings';

/** Aggregated CI state for the head commit. `none` = no checks configured. */
export type CheckState = 'success' | 'failure' | 'pending' | 'none';

/** What CI last concluded: any check state but `pending`. */
export type SettledCheckState = Exclude<CheckState, 'pending'>;

export interface CheckSummary {
  state: CheckState;
  total: number;
  passed: number;
  failed: number;
  pending: number;
  /**
   * Of `pending`, the checks that actually run: check runs in progress or queued for a runner,
   * commit statuses a CI service reported as started. The rest wait on something that may never
   * come (a required check never reported, a workflow awaiting approval, a deployment waiting
   * for a reviewer). Absent in snapshots stored before Prowl told them apart.
   */
  running?: number;
  /**
   * Of `failed`, the check runs that "Re-run failed" can restart (`RERUNNABLE`): not commit
   * statuses nor runs waiting for an action. Absent in snapshots stored before Prowl counted them.
   */
  rerunnable?: number;
  /** Skipped, neutral and cancelled-by-user checks. */
  neutral: number;
}

/** How a check run or commit status counts: SUCCESS passed; FAILURE and its kin failed. */
export type CheckItemState = 'passed' | 'failed' | 'pending' | 'neutral';

/** One check run or commit status of the head commit, as the expanded card lists it. */
export interface CheckItem {
  name: string;
  state: CheckItemState;
  /** The check's own page; null when GitHub has none. Not yet checked against the allowlist. */
  url: string | null;
  /** The base branch's protection requires it to pass before merging. */
  required: boolean | null;
}

/** `none`: no review required (null). `unknown`: not read for this commit, or not recognized. */
export type ReviewDecision =
  | 'approved'
  | 'changes_requested'
  | 'review_required'
  | 'none'
  | 'unknown';

export type ReviewState = 'approved' | 'changes_requested' | 'commented' | 'dismissed';

export interface Review {
  /** GraphQL node id; used to detect new reviews between polls. */
  id: string;
  author: string;
  /** Posted by an app account (Copilot code review, CodeRabbit...), as for `Actor.isBot`. */
  isBot: boolean;
  state: ReviewState;
  submittedAt: string;
}

export interface Reviewer {
  login: string;
  /** Empty for a deleted account. */
  avatarUrl: string;
  /** `requested`: asked to review and has not reviewed yet. */
  state: ReviewState | 'requested';
}

/** GitHub's `mergeable` field. `unknown` while GitHub computes it. */
export type Mergeable = 'mergeable' | 'conflicting' | 'unknown';

/** GitHub's `mergeStateStatus`, lower-cased. `clean` means ready to merge. */
export type MergeStateStatus =
  | 'clean'
  | 'blocked'
  | 'behind'
  | 'dirty'
  | 'draft'
  | 'has_hooks'
  | 'unstable'
  | 'unknown';

export type MergeMethod = 'merge' | 'squash' | 'rebase';

export type PullRequestState = 'open' | 'closed' | 'merged';

export interface Label {
  name: string;
  /** Six hex digits without `#`, validated by the mapper. */
  color: string;
}

export interface Actor {
  login: string;
  avatarUrl: string;
  /**
   * An app account (Dependabot, Renovate...): GraphQL `__typename` is `Bot`, or the login ends
   * with `[bot]` (REST spells bot logins that way, GraphQL leaves the suffix off).
   */
  isBot: boolean;
}

export interface PullRequest {
  /** GraphQL node id. Stable key everywhere in Prowl. */
  id: string;
  number: number;
  title: string;
  url: string;
  repo: {
    owner: string;
    name: string;
    /** `owner/name` */
    nameWithOwner: string;
  };
  author: Actor | null;
  state: PullRequestState;
  isDraft: boolean;
  headRefName: string;
  baseRefName: string;
  headSha: string;
  createdAt: string;
  updatedAt: string;
  /**
   * When the head commit was committed (`committedDate`). A rebase, an amend or "Update branch"
   * renews it; comments, reviews and labels do not.
   */
  lastCommitAt: string;
  checks: CheckSummary;
  reviewDecision: ReviewDecision;
  /** Latest review per reviewer, newest first. */
  reviews: Review[];
  /** Logins of the users whose review is requested (team requests are in `Snapshot.teamRequests`). */
  requestedReviewers: string[];
  /**
   * When each reviewer still requested was last asked (`ReviewRequestedEvent`), keyed by
   * lowercase login or `teamKey`. Absent in snapshots stored before Prowl read it; a reviewer
   * missing from it was asked at an unknown time.
   */
  reviewRequestedAt?: Record<string, string>;
  mergeable: Mergeable;
  mergeStateStatus: MergeStateStatus;
  labels: Label[];
  /** Unresolved review threads. */
  unresolvedThreads: number;
  /** Nested connections whose remaining results are available only on GitHub. */
  incomplete?: string[];
  /** Issue comments plus review comments (`totalCommentsCount`). */
  commentCount: number;
  /**
   * The latest issue comment, bot's or not; `isBot` as for `Actor.isBot`. Only unread facts
   * (`activityKey`) and snapshots without `lastHumanComment` read it.
   */
  lastComment: { author: string; isBot: boolean; createdAt: string } | null;
  /**
   * The latest issue comment not by a bot among the last 20 (`COMMENTS_READ`), so a CI or
   * coverage report posted after a question does not hide it: whose turn and `comment_new`
   * follow it. Absent in snapshots stored before Prowl read it (both then fall back on
   * `lastComment`).
   */
  lastHumanComment?: { author: string; createdAt: string } | null;
  /** Set once the PR is merged or closed. */
  closedBy: string | null;
  /**
   * The GitHub stack this PR belongs to (GitHub's stacked pull requests, not a chain of branches
   * someone built by hand): which one, how many PRs, this one's place (1 merges first, into
   * `base`). Absent outside a stack. `open` and `bottom` (the lowest open position) come from
   * GitHub's list of the stack's entries, absent when it was cut: a merged PR may keep its place.
   */
  stack?: {
    id: string;
    number: number;
    size: number;
    position: number;
    base: string;
    open?: number;
    bottom?: number;
  };
  /** Merge methods the repository allows. */
  allowedMergeMethods: MergeMethod[];
  /** What the merge dialog starts on: the method the viewer used last here, else the repo's. */
  defaultMergeMethod: MergeMethod;
  viewerCanUpdate: boolean;
  viewerCanMergeAsAdmin: boolean;
  viewerCanEnableAutoMerge: boolean;
  viewerCanDisableAutoMerge: boolean;
  /** The viewer has write access to the repository (GraphQL has no `viewerCanMerge`). */
  viewerCanMerge: boolean;
  /** The repository lets pull requests merge themselves once their requirements pass. */
  autoMergeAllowed: boolean;
  /** Auto-merge is on: GitHub merges with `method` once the requirements pass. */
  autoMerge: { method: MergeMethod; enabledBy: string | null } | null;
  /**
   * GitHub's merge queue holds it (`isInMergeQueue`): it merges once the queue reaches it.
   * Absent in snapshots stored before Prowl read it.
   */
  inMergeQueue?: boolean;
}

/**
 * What the expanded card shows beyond `PullRequest`. Fetched when a card is expanded (never
 * polled, never stored): the head commit's checks, who reviewed, and the base branch's rules.
 */
export interface PullRequestDetail {
  /** Failed first, then pending, passed and neutral; GitHub's order within each. */
  checks: CheckItem[];
  /** Checks GitHub counts on the head commit; more than `checks.length` when a cap cut the list. */
  checksTotal: number;
  /** Changes requested first, then requested, approved, commented, dismissed. */
  reviewers: Reviewer[];
  /** Approvals the base branch's protection asks for; null when none, or not visible to the token. */
  requiredApprovals: number | null;
  /** The base branch needs every review conversation resolved before merging. */
  requiresConversationResolution: boolean;
  /** Effective methods from readable branch rules; absent means not verified. */
  allowedMergeMethods?: MergeMethod[];
  /**
   * Present when the base branch merges through a merge queue: the PR's place in it, or null when
   * it is not queued. Absent: no queue.
   */
  mergeQueue?: { position: number; estimatedSeconds: number | null } | null;
  /** The commit title GitHub would use for a squash or a merge commit, from the repository's settings. */
  commitTitles?: { squash: string; merge: string };
  /** Where the head commit is deployed (GitHub Deployments), newest first, one per environment. */
  deployments?: { environment: string; state: CheckItemState; url: string | null }[];
  warnings?: string[];
}

/** A review conversation on the diff, as an expanded card lists it (read on demand, never stored). */
export interface ReviewThread {
  id: string;
  resolved: boolean;
  /** The code it was about changed since. */
  outdated: boolean;
  path: string;
  line: number | null;
  canResolve: boolean;
  canReply: boolean;
  /**
   * Every comment of the thread; `comments` holds the last three, oldest first, after the
   * opening one when they leave it out.
   */
  commentCount: number;
  comments: { author: string; text: string; createdAt: string; url: string }[];
}

/**
 * `review_requested`: review asked of the viewer directly; `team_review_requested`: asked of a
 * team the viewer belongs to (one viewer-team search, filtered by `Settings.unfollowedTeams`).
 */
export type SectionKind =
  /** Derived, never searched: the PRs of the other sections where it is the viewer's turn. */
  | 'your_turn'
  | 'authored'
  | 'review_requested'
  | 'team_review_requested'
  | 'mentioned'
  | 'assigned'
  | 'custom';

export interface Section {
  id: string;
  kind: SectionKind;
  label: string;
  enabled: boolean;
  /** Only for `custom`: a GitHub search query. `is:pr` is enforced. */
  query?: string;
}

/** A team the viewer belongs to, as `GET /user/teams` lists it. */
export interface Team {
  /** Organization login. */
  org: string;
  slug: string;
  name: string;
}

/** Why team discovery failed: a `GitHubError` kind, or `missing_scope` (no `read:org`). */
export type TeamsErrorKind = ErrorKind | 'missing_scope';

/** The viewer's teams, stored under `teams` by the service worker. */
export interface TeamsState {
  /** Discovery hit its page bound; never exclude requests from incomplete membership. */
  incomplete?: boolean;
  /** Whose teams these are: another account's are discovered again. */
  login: string;
  /** Last discovery attempt; the poller retries after 24 h (1 h after a failure). */
  fetchedAt: string;
  /** Sorted by key. The last list GitHub returned: a failed refresh keeps it. */
  teams: Team[];
  /** Why the last attempt failed (`message` can be shown as is); null when it worked. */
  error: { kind: TeamsErrorKind; message: string } | null;
}

export interface Viewer {
  login: string;
  avatarUrl: string;
  name: string | null;
}

/** Coverage of a bounded section search; an absent total never means zero. */
export interface SectionCoverage {
  hasMore: boolean;
  partial?: boolean;
  stale?: boolean;
  /** The section's search queries, each with its own cursor; totals must not be summed across queries that overlap. */
  queries: { query: string; cursor: string | null; total?: number }[];
}

/** Everything one successful poll produced. Persisted by the service worker. */
export interface Snapshot {
  /** When the last complete poll started reading GitHub (see `seenUntil`). */
  fetchedAt: string;
  viewer: Viewer;
  pullRequests: Record<string, PullRequest>;
  /** Section id -> ordered PR ids. A PR may appear in several sections. */
  sections: Record<string, string[]>;
  sectionCoverage?: Record<string, SectionCoverage>;
  /** Sections not yet searched in a progressive publication. */
  sectionsPending?: string[];
  /**
   * Section id -> fingerprint of what its search asked for (`sectionScopes`); a pending section
   * keeps the previous poll's. Absent (older snapshots) means unknown: nothing counts as new.
   */
  sectionScopes?: Record<string, string>;
  /**
   * Section id -> why it could not be loaded in this poll: a custom section's invalid query, a
   * search GitHub refused or gave up on (such a section has no entry in `sections`), or the team
   * section's missing scope, no team, or failed team searches (it keeps the PRs of the teams that
   * loaded). Absent means none.
   */
  sectionErrors?: Record<string, string>;
  /**
   * PR id -> keys (`teamKey`) of the viewer's followed teams that the PR asks to review, read
   * from its review requests, for the PRs of the `team_review_requested` section. Absent means none.
   */
  teamRequests?: Record<string, string[]>;
  /**
   * PR id -> check state of its last poll that was not `pending`, for the PRs whose checks are
   * pending now, so failure -> pending -> success still reports `ci_passed`. Absent means none.
   */
  settledChecks?: Record<string, SettledCheckState>;
  /**
   * PR node id -> observed CI outcome count, ordered by last increment (oldest first).
   * Includes all current PRs and at most 200 absent PRs. Missing counters start at zero.
   */
  ciOutcomes?: Record<string, number>;
  /**
   * PR id -> when its merge facts (`reviewDecision`, `mergeable`, `mergeStateStatus`,
   * `viewerCanUpdate`) were read; they are carried from poll to poll while the PR is unchanged.
   * Absent means never: they are read again.
   */
  mergeStateAt?: Record<string, string>;
  /** PR ids whose merge facts are aged, deferred, dropped or unread; those with a date keep it. */
  mergeStateDue?: string[];
  /**
   * PR ids whose merge facts no read has settled since they joined the list: unknown, never
   * reset by a change, so their first read is no news (`diffSnapshots`). Absent means none.
   */
  mergeUnread?: string[];
  /**
   * PR id -> the merge facts last read, for PRs whose facts a change reset to unknown and no read
   * has settled since: the diff compares their next read with these, so a PR ready before and
   * after the change is no news, even when a failed poll or the read budget stored it unknown.
   * Absent means none.
   */
  mergeLastRead?: Record<string, MergeFacts>;
}

/**
 * Whose the stored snapshot is and when its poll read GitHub: a few bytes that say how fresh the
 * list is without reading it (up to about 0.5 MB), for triggers that wake often (window focus,
 * the fast lane's minute alarm).
 */
export interface SnapshotStamp {
  login: string;
  fetchedAt: string;
}

/**
 * The pull requests the sections list, each once. `pullRequests` holds more: a PR merged or
 * closed since the last poll is kept one poll to tell it.
 */
export const listedPullRequests = (snapshot: Snapshot): PullRequest[] =>
  [...new Set(Object.values(snapshot.sections).flat())].flatMap(
    (id) => snapshot.pullRequests[id] ?? [],
  );

export type PrEventType =
  | 'ci_failed'
  | 'ci_passed'
  | 'review_new'
  | 'approved'
  | 'changes_requested'
  | 'comment_new'
  | 'ready_to_merge'
  | 'merged'
  | 'closed'
  /** A review was asked of the viewer (`whoseTurn` reason `review_requested`), new PRs included. */
  | 'review_requested'
  /** A PR became the viewer's turn (see `whoseTurn`) without another event saying why. */
  | 'your_turn';

export interface PrEvent {
  /** Deterministic: the same change always produces the same id (used for dedupe). */
  id: string;
  type: PrEventType;
  prId: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  /** Who caused it, when known. */
  actor: string | null;
  at: string;
  /** `your_turn` only: why it became the viewer's move (absent in events held before). */
  reason?: TurnReason;
}

/** An event quiet hours silenced, waiting for the digest (`quietHeld`). */
export interface HeldEvent {
  event: PrEvent;
  /** When it was held (ISO): the digest drops what waited over a day. */
  heldAt: string;
}

export interface RateLimit {
  limit: number;
  remaining: number;
  /** ISO timestamp. */
  resetAt: string;
}

export type ErrorKind =
  | 'unauthorized'
  | 'forbidden'
  | 'rate_limited'
  | 'not_found'
  | 'validation'
  | 'server'
  | 'network'
  | 'graphql';

export interface PollState {
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  /** Poll attempts are skipped until this time (backoff or rate limit). */
  nextAllowedAt: string | null;
  consecutiveFailures: number;
  rateLimit: RateLimit | null;
  /** Why the last poll failed; `status` is the HTTP status when GitHub answered with one. */
  lastError: { kind: ErrorKind; message: string; status?: number } | null;
  /** True while the serialized poll runs, including background merge enrichment. */
  inFlight: boolean;
  /** Present once the list is published; ids of the merge batch currently being read.
   * An empty array means enrichment is finishing. Absent while searching or idle. */
  mergePending?: string[];
}

export type AuthMethod = 'pat' | 'oauth';

export interface AuthState {
  method: AuthMethod;
  token: string;
  /** `classic`, `fine_grained` or `oauth`, from the token prefix. */
  tokenType: 'classic' | 'fine_grained' | 'oauth' | 'unknown';
  /** Classic PAT / OAuth scopes from `X-OAuth-Scopes`; empty for fine-grained tokens. */
  scopes: string[];
  viewer: Viewer;
  createdAt: string;
  /**
   * When GitHub says the token expires (ISO), from `GitHub-Authentication-Token-Expiration`; null
   * for a token that never does. Absent when unknown: a header Prowl could not read, or a sign-in
   * stored before Prowl looked.
   */
  expiresAt?: string | null;
}

export type * from './modelSettings';

/**
 * Whether this device mirrors its settings through Chrome sync, and why the last write there
 * failed. Device-local: it never goes to `chrome.storage.sync` itself.
 */
export interface SyncState {
  enabled: boolean;
  /** Why settings could not be written to Chrome sync (over its quota...); null when they were. */
  error: string | null;
  /**
   * This device's id (random, made at its first push), stamped as `writer` on the copies it syncs
   * so it can tell its own writes from another device's.
   */
  deviceId?: string;
}

/** The manifest command that opens the side panel from the keyboard. */
export const OPEN_PANEL_COMMAND = 'open-panel';

/** Keys used in `chrome.storage.local`. The token never goes to `storage.sync`. */
export const STORAGE_KEYS = {
  sync: 'sync',
  settings: 'settings',
  auth: 'auth',
  snapshot: 'snapshot',
  /** `SnapshotStamp` of `snapshot`, written and removed with it by `src/lib/storage/storage.ts`. */
  snapshotStamp: 'snapshotStamp',
  pollState: 'pollState',
  prLocal: 'prLocal',
  teams: 'teams',
  panelState: 'panelState',
  /** Events quiet hours hold for the digest; removed at sign-out. */
  quietHeld: 'quietHeld',
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

/**
 * Why a poll is asked for; the worker's cadence policy (`src/lib/time/cadence.ts`) decides from
 * it whether the poll may run now. The worker's own: `schedule` (the poll alarm), `startup`,
 * `inbox` (a pull request thread changed), `ci` (CI runs on a listed PR), `focus` (a Chrome
 * window came back). The panel's (`PanelPollReason`): `panel` (opened or shown again), `user`
 * (an explicit Refresh or retry), `change` (settings saved, an action done, signed in).
 */
export type PollReason = 'schedule' | 'startup' | 'inbox' | 'ci' | 'focus' | PanelPollReason;
export type PanelPollReason = 'panel' | 'user' | 'change';

/** Messages the side panel sends to the service worker via `chrome.runtime.sendMessage`. */
export type BackgroundRequest =
  | { type: 'poll'; reason: PanelPollReason }
  | {
      type: 'markSeen';
      prIds: string[];
      versions: Record<string, { updatedAt: string; facts: string }>;
    }
  /** Refresh only the merge facts of a consulted PR, without searching again. */
  | { type: 'refreshMergeState'; prId: string; headSha: string }
  /** Hints from visible cards; changes priority only, never starts a GitHub request. */
  | { type: 'mergePriority'; prIds: string[] }
  | { type: 'signedOut' }
  /** Discover the viewer's teams again now, then poll; answered once that poll is done. */
  | { type: 'refreshTeams' };

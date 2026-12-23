/** Merge facts during a poll: which to keep, which to read (a bounded number), which to trust. */
import {
  type MergeFacts,
  mergeabilityPending,
  mergeFacts,
  mergeFactsKnown,
} from '../mergeEligibility';
import type { PrLocalState, PullRequest, Snapshot } from '../model';
import { jsonEqual } from '../storage/guards';
import { isSnoozed } from '../storage/prLocal';
import type { PartialError } from './client';
import { GitHubError } from './errors';
import type { FetchResult, FetchSettings } from './fetchPullRequests';
import { mapMergeState } from './mapPullRequest';
import { MERGE_STATE_QUERY, type MergeStateData, type MergeStateNode } from './queries';

type ReadGitHub = <T extends { rateLimit: unknown }>(
  query: string,
  variables: Record<string, unknown>,
) => Promise<T>;

/** False for a hole (null) and for `{}`, what a fragment on another type selects. */
export const isNode = <T extends { id: string }>(
  node: T | Record<string, never> | null | undefined,
): node is T => typeof node?.id === 'string';

/** PRs per `ProwlMergeState`: about 7 s when GitHub has to compute every one of them. */
const MERGE_STATE_BATCH = 10;
/** PRs read per poll, even on a cold cache: each costs GitHub a branch-rule evaluation. */
const MERGE_STATE_PER_POLL = 20;
/** Merge facts no search field gives away (a base branch that moved on) are read again after this. */
const MERGE_STATE_MAX_AGE_MS = 15 * 60 * 1000;
/** A snoozed PR is out of sight: its unchanged facts can wait longer. */
const SNOOZED_MERGE_STATE_MAX_AGE_MS = 60 * 60 * 1000;

/** What the search says about a PR, for telling whether anything changed since the last poll. */
const searchFacts = (pr: PullRequest) => ({
  ...pr,
  reviewDecision: null,
  mergeable: null,
  mergeStateStatus: null,
  viewerCanUpdate: null,
  viewerCanMergeAsAdmin: null,
  viewerCanEnableAutoMerge: null,
  viewerCanDisableAutoMerge: null,
});
// Compared by value, not as JSON text: Chrome storage may reorder keys, nested ones included.
const sameSearchFacts = (a: PullRequest, b: PullRequest) =>
  jsonEqual(searchFacts(a), searchFacts(b));

/** What GitHub's merge verdict depends on among the search facts. */
const verdictInputs = (pr: PullRequest) => ({
  state: pr.state,
  isDraft: pr.isDraft,
  headSha: pr.headSha,
  baseRefName: pr.baseRefName,
  checks: pr.checks,
  reviews: pr.reviews,
  unresolvedThreads: pr.unresolvedThreads,
});

/**
 * The merge facts `pr` starts a poll with, given its previous copy `before`. They are kept (though
 * due for a read) when only things that cannot move GitHub's verdict changed: a comment, a label,
 * the title, requested reviewers. Resetting them on any change made a ready PR leave the badge's
 * count until its batch was read, then come back as news. They turn unknown when checks, reviews,
 * conversations, the draft flag, the head or the base changed: a cached `clean` must not outlive
 * a failing check.
 */
export const carriedMergeFacts = (before: PullRequest, pr: PullRequest): MergeFacts =>
  jsonEqual(verdictInputs(before), verdictInputs(pr)) ? mergeFacts(before) : mapMergeState({});

/**
 * PRs of `fetched` whose merge facts no read has settled (`Snapshot.mergeUnread`): new to
 * `previous` or still unread there, and not read by this poll. Their first read is no news. A PR
 * read once stays read, even when a change resets its facts: its next read can be news, compared
 * with the facts read before the change (`lastReadMergeFacts`).
 */
export function unreadMergeFacts(
  fetched: Pick<FetchResult, 'pullRequests' | 'mergeStateAt'>,
  previous: Pick<Snapshot, 'pullRequests' | 'mergeUnread'> | null,
): string[] | undefined {
  const unread = Object.keys(fetched.pullRequests).filter(
    (id) =>
      !fetched.mergeStateAt[id] &&
      (!previous?.pullRequests[id] || previous.mergeUnread?.includes(id)),
  );
  return unread.length ? unread : undefined;
}

/**
 * The facts last read (`Snapshot.mergeLastRead`) of the PRs of `fetched` whose facts are unknown
 * now, because a change reset them (`carriedMergeFacts`) or a read left them in doubt, and that
 * this poll has not read again. Taken from `previous`, and carried from poll to poll: a PR that a
 * failed poll or the read budget leaves unknown still compares its next read with what was read
 * before the change.
 */
export function lastReadMergeFacts(
  fetched: Pick<FetchResult, 'pullRequests' | 'mergeStateAt'>,
  previous: Pick<Snapshot, 'pullRequests' | 'mergeLastRead'> | null,
): Record<string, MergeFacts> | undefined {
  const lastRead: Record<string, MergeFacts> = {};
  for (const pr of Object.values(fetched.pullRequests)) {
    const before = previous?.pullRequests[pr.id];
    if (!before || fetched.mergeStateAt[pr.id] || mergeFactsKnown(pr)) continue;
    const facts = mergeFactsKnown(before) ? mergeFacts(before) : previous?.mergeLastRead?.[pr.id];
    if (facts) lastRead[pr.id] = facts;
  }
  return Object.keys(lastRead).length ? lastRead : undefined;
}

/**
 * The merge facts a read of `node` (the PR's current head) settles, or null while GitHub is still
 * computing them, as after the base moved. On null the carried facts stand and the PR stays due,
 * so a ready PR does not flip out of ready and back as news. Polls and card reads share this rule.
 */
export function settledMergeFacts(node: Partial<MergeStateNode>): MergeFacts | null {
  const facts = mapMergeState(node);
  return mergeabilityPending(facts) ? null : facts;
}

/**
 * Open PRs whose merge facts are due, listed in `mergeStateDue`. Also carries each read date that
 * still holds, which is only while the PR's search facts are unchanged.
 */
function staleMergeStates(
  result: FetchResult,
  previous: Pick<Snapshot, 'pullRequests' | 'mergeStateAt'> | null,
  local: PrLocalState,
): PullRequest[] {
  const now = Date.now();
  const stale: PullRequest[] = [];
  const snoozed = (pr: PullRequest) => isSnoozed(local, pr.id, now);
  for (const pr of Object.values(result.pullRequests)) {
    if (pr.state !== 'open') continue;
    const before = previous?.pullRequests[pr.id];
    const readAt = previous?.mergeStateAt?.[pr.id];
    const valid =
      before !== undefined &&
      sameSearchFacts(before, pr) &&
      readAt !== undefined &&
      now - Date.parse(readAt) <
        (snoozed(pr) ? SNOOZED_MERGE_STATE_MAX_AGE_MS : MERGE_STATE_MAX_AGE_MS) &&
      mergeFactsKnown(before);
    if (before && sameSearchFacts(before, pr) && readAt) result.mergeStateAt[pr.id] = readAt;
    if (!valid) {
      result.mergeStateDue ??= [];
      result.mergeStateDue.push(pr.id);
      stale.push(pr);
    }
  }
  // Unsnoozed first, then the oldest read, so deferred PRs get their turn.
  const age = (pr: PullRequest) => Date.parse(previous?.mergeStateAt?.[pr.id] ?? '') || 0;
  stale.sort((a, b) => Number(snoozed(a)) - Number(snoozed(b)) || age(a) - age(b));
  return stale;
}

/**
 * The positions in a merge batch of `size` that `errors` name (`nodes.<i>…`): only those nodes'
 * facts are in doubt. An error that names no node (no path, `rateLimit`) puts the whole batch in
 * doubt.
 */
function doubtedNodes(errors: readonly PartialError[], size: number): Set<number> {
  const doubted = new Set<number>();
  for (const { path } of errors) {
    const index = path?.[0] === 'nodes' ? path[1] : undefined;
    if (typeof index !== 'number') return new Set(Array.from({ length: size }, (_, i) => i));
    doubted.add(index);
  }
  return doubted;
}

/**
 * Takes the next batch out of `stale`, priority hints first (`priorityIds`: consulted cards, then
 * cards on screen). The poll's last batch keeps 2 slots for the oldest reads, so constant hints
 * cannot starve the rest.
 */
function takeMergeBatch(
  stale: PullRequest[],
  count: number,
  priorityIds: readonly string[],
  previous: Pick<Snapshot, 'mergeStateAt'> | null,
): PullRequest[] {
  const priority = new Map(priorityIds.map((id, index) => [id, index]));
  stale.sort(
    (a, b) =>
      (priority.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
      (priority.get(b.id) ?? Number.MAX_SAFE_INTEGER),
  );
  const fair =
    count + MERGE_STATE_BATCH >= MERGE_STATE_PER_POLL
      ? [...stale]
          .sort(
            (a, b) =>
              (Date.parse(previous?.mergeStateAt?.[a.id] ?? '') || 0) -
              (Date.parse(previous?.mergeStateAt?.[b.id] ?? '') || 0),
          )
          .slice(0, 2)
      : [];
  const chosen = new Set(
    fair.concat(stale.filter((pr) => !fair.includes(pr)).slice(0, MERGE_STATE_BATCH - fair.length)),
  );
  const batch = stale.filter((pr) => chosen.has(pr));
  for (const pr of batch) stale.splice(stale.indexOf(pr), 1);

  return batch;
}

/**
 * Fills in the merge facts of the PRs in `result`. Facts from `previous` stand while they are
 * known, the PR's search facts are unchanged, and they were read under 15 minutes ago (an hour
 * when snoozed). The others are read in batches of 10, at most 20 PRs per poll; the rest keep
 * their facts and stay in `mergeStateDue`. Each batch is published first (`onProgress` with its
 * ids, which the cards show as pending), and the result once more at the end. A batch GitHub
 * gives up on (`server`) keeps the previous facts and is tried again next poll.
 */
export async function readMergeState({
  result,
  previous,
  local,
  read,
  onProgress,
  priorityIds,
  partialErrors = () => [],
  reportPartial,
}: {
  result: FetchResult;
  settings: FetchSettings;
  previous: Pick<Snapshot, 'pullRequests' | 'mergeStateAt'> | null;
  local: PrLocalState;
  read: ReadGitHub;
  onProgress?: (result: FetchResult, mergePending: string[]) => Promise<void>;
  priorityIds: () => readonly string[];
  partialErrors?: () => readonly PartialError[];
  reportPartial?: (id: string, messages: string[]) => void;
}): Promise<void> {
  const stale = staleMergeStates(result, previous, local);
  for (
    let count = 0;
    stale.length > 0 && count < MERGE_STATE_PER_POLL;
    count += MERGE_STATE_BATCH
  ) {
    const batch = takeMergeBatch(stale, count, priorityIds(), previous);

    await onProgress?.(
      result,
      batch.map(({ id }) => id),
    );
    let nodes: MergeStateData['nodes'] = null;
    try {
      ({ nodes } = await read<MergeStateData>(MERGE_STATE_QUERY, {
        ids: batch.map(({ id }) => id),
      }));
    } catch (error) {
      if (!(error instanceof GitHubError) || error.kind !== 'server') throw error;
    }
    const errors = partialErrors();
    const doubted = doubtedNodes(errors, batch.length);
    const messages = errors.map(({ message }) => message);
    for (const [id, ids] of Object.entries(result.sections)) {
      if (batch.some((pr, index) => doubted.has(index) && ids.includes(pr.id)))
        reportPartial?.(id, messages);
    }
    const readAt = new Date().toISOString();
    batch.forEach((pr, index) => {
      const node = nodes?.[index];
      // A hole, or a failed batch, keeps the carried facts. Facts for another head, or for a node
      // an error names, are unknown and unread: the next poll asks again.
      if (!isNode(node)) return;
      if (node.headRefOid !== pr.headSha || doubted.has(index)) {
        result.pullRequests[pr.id] = { ...pr, ...mapMergeState({}) };
        delete result.mergeStateAt[pr.id];
        return;
      }
      const facts = settledMergeFacts(node);
      if (!facts) return;
      result.pullRequests[pr.id] = { ...pr, ...facts };
      result.mergeStateAt[pr.id] = readAt;
      result.mergeStateDue = result.mergeStateDue?.filter((id) => id !== pr.id);
    });
  }
  if (result.mergeStateDue?.length === 0) delete result.mergeStateDue;
  await onProgress?.(result, []);
}

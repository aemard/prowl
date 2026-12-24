/**
 * Merging the bottom of a GitHub stack. Only GitHub's asynchronous merge API merges stacked pull
 * requests: asked to merge one, it merges it with every open pull request below it, atomically,
 * or adds them all to the merge queue. Prowl asks for the top of the ready part, pinned to the
 * head the user saw. The API pins nothing else, so the listed heads and the top's stack are read
 * from GitHub just before (`ProwlStackHeads`): a head that moved, or an open pull request at or
 * below the top that the user did not confirm (added, reopened, reordered), refuses the merge.
 * Then Prowl follows the operation
 * until GitHub says how it ended. Both REST endpoints are documented under REST version
 * 2026-03-10 only, so they ask for it.
 */
import { t } from '../i18n';
import type { MergeMethod, PullRequest } from '../model';
import { isRecord } from '../storage/guards';
import type { GitHubClient } from './client';
import { GitHubError } from './errors';

/** Entries read from the top's stack: a longer stack cannot be confirmed and merges nothing. */
const STACK_ENTRIES = 100;

/**
 * The current heads of the stack's listed members and the top's stack entries (1 point,
 * `Query cost` in docs/github-api.md).
 */
export const STACK_HEADS_QUERY = /* GraphQL */ `
query ProwlStackHeads($ids: [ID!]!, $top: ID!) {
  nodes(ids: $ids) {
    ... on PullRequest {
      id
      headRefOid
    }
  }
  top: node(id: $top) {
    ... on PullRequest {
      stackEntry {
        position
        stack {
          entries(first: ${STACK_ENTRIES}) {
            totalCount
            nodes { position pullRequest { id state } }
          }
        }
      }
    }
  }
}`;

type Member = Pick<PullRequest, 'id' | 'headSha'>;

/**
 * A listed member's head is no longer the one the user saw, or the stack's open run up to the top
 * is no longer the listed one: nothing was sent. `heads` is what GitHub reported per member id
 * (null: gone, or not a pull request).
 */
export class StackChangedError extends GitHubError {
  constructor(readonly heads: Readonly<Record<string, string | null>>) {
    super('validation', t('stackChangedSinceOpened'));
  }
}

/**
 * The ids of the open pull requests at or below the top, bottom to top, from GitHub's `top`
 * answer; undefined unless every entry is listed. An entry the token cannot see counts as open,
 * so it never matches a listed member.
 */
function openRunUpToTop(top: unknown): (string | null)[] | undefined {
  const entry = isRecord(top) && isRecord(top.stackEntry) ? top.stackEntry : undefined;
  const entries = entry && isRecord(entry.stack) ? entry.stack.entries : undefined;
  if (!entry || typeof entry.position !== 'number' || !isRecord(entries)) return undefined;
  const { nodes, totalCount } = entries;
  if (!Array.isArray(nodes) || nodes.length !== totalCount || !nodes.every(isRecord))
    return undefined;
  const topPosition = entry.position;
  return nodes
    .filter(({ position }) => typeof position === 'number' && position <= topPosition)
    .filter(({ pullRequest: pr }) => !isRecord(pr) || pr.state === 'OPEN')
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map(({ pullRequest: pr }) => (isRecord(pr) && typeof pr.id === 'string' ? pr.id : null));
}

/**
 * Throws `StackChangedError` unless every member's head on GitHub is the one listed and the open
 * pull requests at or below the top (the last member) are exactly the members, in order: what
 * GitHub merges when asked to merge the top.
 */
async function checkStack(client: GitHubClient, members: readonly Member[]): Promise<void> {
  const data = await client.graphql<{ nodes?: unknown; top?: unknown }>(
    STACK_HEADS_QUERY,
    { ids: members.map(({ id }) => id), top: members.at(-1)?.id },
    { partial: true },
  );
  if (!Array.isArray(data.nodes)) throw new GitHubError('server', t('githubReturnedNoData'));
  const heads: Record<string, string | null> = Object.fromEntries(
    members.map(({ id }) => [id, null]),
  );
  for (const node of data.nodes)
    if (isRecord(node) && typeof node.id === 'string' && typeof node.headRefOid === 'string')
      if (node.id in heads) heads[node.id] = node.headRefOid;
  if (members.some(({ id, headSha }) => heads[id] !== headSha)) throw new StackChangedError(heads);
  const run = openRunUpToTop(data.top);
  if (run?.join(' ') !== members.map(({ id }) => id).join(' ')) throw new StackChangedError(heads);
}

interface MergeAsync {
  status?: 'pending' | 'merged' | 'enqueued' | 'failed';
  details?: { uuid?: string; message?: string };
  message?: string;
}

interface StackMergeOptions {
  method: MergeMethod;
  /** Add to the merge queue instead of merging now. */
  queue: boolean;
  /** Called once GitHub accepted the request and Prowl starts following the pending operation. */
  onAccepted?: () => void;
}

/** How a stack merge ended: done, queued, or still running when Prowl stopped waiting. */
type StackMergeOutcome = 'merged' | 'enqueued' | 'pending';

/** The REST version that documents `merge-async`. */
export const MERGE_ASYNC_VERSION = '2026-03-10';
/** 409: a merge request is already pending for this pull request; the body names it. */
const ALREADY_PENDING = 409;
const POLLS = 30;
const POLL_MS = 2_000;

/**
 * Merges `top` and every open pull request below it in its stack (or queues them), once GitHub
 * confirmed `members`, the run the user confirmed bottom to top (`top` last): their heads, and that
 * they are the stack's open pull requests up to `top`. GitHub answers 202
 * with a pending operation, 200 when the pull request is already merged or queued, and 409 with
 * the operation already pending (asked twice, from another tab or device), which Prowl follows
 * like its own; `onAccepted` hears when following starts. Throws `StackChangedError` when a head
 * moved or the run changed, `GitHubError` when GitHub refuses
 * or reports a failure (a rule, a conflict).
 */
export async function mergeStackUpTo(
  client: GitHubClient,
  top: Pick<PullRequest, 'repo' | 'number' | 'headSha'>,
  members: readonly Member[],
  { method, queue, onAccepted }: StackMergeOptions,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<StackMergeOutcome> {
  await checkStack(client, members);
  const { owner, name } = top.repo;
  const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls/${top.number}/merge-async`;
  const body = queue
    ? { sha: top.headSha, merge_action: 'merge_queue' }
    : { sha: top.headSha, merge_action: 'direct_merge', merge_method: method };
  const options = { apiVersion: MERGE_ASYNC_VERSION };
  const started = await client.restResponse<MergeAsync | undefined>('PUT', path, body, {
    ...options,
    accept: [ALREADY_PENDING],
  });
  let answer = started.data;
  const uuid = answer?.details?.uuid;
  if (started.status === ALREADY_PENDING) {
    if (!uuid)
      throw new GitHubError('validation', answer?.message || t('githubDidNotConfirmTheMerge'));
    answer = { ...answer, status: 'pending' };
  }
  if (answer?.status === 'pending') onAccepted?.();
  for (let poll = 0; answer?.status === 'pending'; poll++) {
    if (!uuid || poll === POLLS) return 'pending';
    await sleep(POLL_MS);
    try {
      answer = await client.rest<MergeAsync>(
        'GET',
        `${path}/${encodeURIComponent(uuid)}`,
        undefined,
        options,
      );
    } catch (error) {
      // GitHub is merging whether or not this read got through: only its answer says "failed".
      // A blip is read again; anything else (a rate limit) would not get better by asking.
      if (!(error instanceof GitHubError)) throw error;
      if (error.kind !== 'network' && error.kind !== 'server') return 'pending';
    }
  }
  if (answer?.status === 'merged' || answer?.status === 'enqueued') return answer.status;
  throw new GitHubError(
    'validation',
    answer?.details?.message || answer?.message || t('githubDidNotConfirmTheMerge'),
  );
}

/**
 * Consulted-card merge reads, and the priority hints that order a poll's merge batches. Card reads
 * take the poll lock, so they never overlap a poll.
 */
import { diffSnapshots } from '../lib/diff/diffSnapshots';
import { env } from '../lib/env';
import { createGitHubClient } from '../lib/github/client';
import { GitHubError, isPollBudgetFailure } from '../lib/github/errors';
import { settledMergeFacts } from '../lib/github/fetchMergeState';
import { MERGE_STATE_QUERY, type MergeStateData } from '../lib/github/queries';
import { parseRateLimit } from '../lib/github/rateLimit';
import { sameLogin, sameSignIn } from '../lib/login';
import { mergeFactsKnown } from '../lib/mergeEligibility';
import type { AuthState, PollState, Settings, Snapshot } from '../lib/model';
import { normalizePrLocal } from '../lib/storage/prLocal';
import { withSignedIn } from '../lib/storage/session';
import { normalizeSettings } from '../lib/storage/settings';
import { getItem, getItems, setItem, withLock } from '../lib/storage/storage';
import { isWaiting, lowBudgetUntil } from '../lib/time/backoff';
import { updateBadge } from './badge';
import { notifyEvents } from './notifier';
import { IDLE, iso, recordPollFailure } from './pollState';

/** PR id -> card reads of it waiting or running. */
const consulted = new Map<string, number>();
/** Panel document -> the ids of its cards on screen, and when it sent them. */
const visibleCards = new Map<string, { ids: string[]; at: number }>();

export function clearMergePriority(): void {
  visibleCards.clear();
}

/**
 * Records the cards a panel document shows. Hints expire after a minute (`mergePriority`), so a
 * panel that closes without clearing them stops counting.
 */
export function setMergePriority(document: string, ids: string[]): void {
  if (ids.length === 0) visibleCards.delete(document);
  else visibleCards.set(document, { ids, at: Date.now() });
}

/** PR ids whose merge facts a poll reads first: consulted cards, then cards on screen. */
export function mergePriority(): string[] {
  for (const [document, entry] of visibleCards) {
    if (Date.now() - entry.at > 60_000) visibleCards.delete(document);
  }
  return [
    ...new Set([...consulted.keys(), ...[...visibleCards.values()].flatMap(({ ids }) => ids)]),
  ];
}

/**
 * Reads one consulted card's merge facts, under the poll lock. A read under a minute old is reused
 * across panels and reopens. A result overtaken by a new head or another sign-in is dropped.
 */
export async function refreshMergeState(id: string, headSha: string): Promise<void> {
  const requestedAuth = await getItem('auth');
  if (!requestedAuth) return;
  consulted.set(id, (consulted.get(id) ?? 0) + 1);
  try {
    await withLock('prowl:poll', () => refreshCard(id, headSha, requestedAuth));
  } finally {
    const remaining = (consulted.get(id) ?? 1) - 1;
    if (remaining) consulted.set(id, remaining);
    else consulted.delete(id);
  }
}

async function refreshCard(id: string, headSha: string, requestedAuth: AuthState): Promise<void> {
  const stored = await getItems(['auth', 'snapshot', 'pollState', 'settings']);
  const { auth, snapshot } = stored;
  const pr = snapshot?.pullRequests[id];
  const { mergePending: _pending, ...state } = stored.pollState ?? IDLE;
  // No poll can still be running under this lock, including after a worker restart.
  state.inFlight = false;
  const now = Date.now();
  if (
    !auth ||
    !sameSignIn(auth, requestedAuth) ||
    !snapshot ||
    !pr ||
    pr.state !== 'open' ||
    !sameLogin(snapshot.viewer.login, auth.viewer.login) ||
    pr.headSha !== headSha ||
    state.lastError?.kind === 'unauthorized' ||
    isWaiting(state.nextAllowedAt, now)
  )
    return;
  const readAt = snapshot.mergeStateAt?.[id];
  if (readAt && now - Date.parse(readAt) < 60_000 && mergeFactsKnown(pr)) return;
  await readMergeState(auth, id, headSha, state, normalizeSettings(stored.settings), now);
}

async function readMergeState(
  auth: AuthState,
  id: string,
  headSha: string,
  state: PollState,
  settings: Settings,
  now: number,
): Promise<void> {
  try {
    const active = await withSignedIn(auth, async () => {
      await setItem('pollState', { ...state, mergePending: [id] });
      return true;
    });
    if (!active) return;
    const client = createGitHubClient({ token: auth.token, apiUrl: env.apiUrl });
    const data = await client.graphql<MergeStateData>(MERGE_STATE_QUERY, { ids: [id] });
    await withSignedIn(auth, async () => {
      if (!(await publishMergeState(auth, id, headSha, data.nodes?.[0], settings))) return;
      const rateLimit = parseRateLimit(data.rateLimit) ?? state.rateLimit;
      await setItem('pollState', {
        ...state,
        rateLimit,
        nextAllowedAt: iso(lowBudgetUntil(now, rateLimit)) ?? state.nextAllowedAt,
      });
    });
  } catch (error) {
    // A card-level GitHub error stays on the card; account-wide and unexpected ones reach the poll.
    if (error instanceof GitHubError && !isPollBudgetFailure(error.kind)) return;
    await withSignedIn(auth, () =>
      recordPollFailure(error, state, now, settings.pollIntervalMinutes),
    );
  } finally {
    // Head changes, missing nodes and failures must also remove the card's indicator.
    await withSignedIn(auth, async () => {
      const latest = await getItem('pollState');
      if (latest?.mergePending) {
        const { mergePending: _pending, ...idle } = latest;
        await setItem('pollState', idle);
      }
    });
  }
}

async function publishMergeState(
  auth: AuthState,
  id: string,
  headSha: string,
  node: NonNullable<MergeStateData['nodes']>[number] | undefined,
  settings: Settings,
): Promise<boolean> {
  const latest = await getItem('snapshot');
  const latestPr = latest?.pullRequests[id];
  // A sign-out or a changed snapshot must never be replaced by this older read.
  if (
    !latest ||
    !latestPr ||
    latestPr.state !== 'open' ||
    !sameLogin(latest.viewer.login, auth.viewer.login) ||
    latestPr.headSha !== headSha
  )
    return false;
  const facts = node?.id === id && node.headRefOid === headSha ? settledMergeFacts(node) : null;
  if (facts) {
    const next: Snapshot = {
      ...latest,
      pullRequests: { ...latest.pullRequests, [id]: { ...latestPr, ...facts } },
      mergeStateAt: { ...latest.mergeStateAt, [id]: new Date().toISOString() },
      mergeStateDue: latest.mergeStateDue?.filter((other) => other !== id),
      mergeUnread: latest.mergeUnread?.filter((other) => other !== id),
      mergeLastRead:
        latest.mergeLastRead &&
        Object.fromEntries(Object.entries(latest.mergeLastRead).filter(([other]) => other !== id)),
    };
    await setItem('snapshot', next);
    await updateBadge();
    await notifyEvents(
      diffSnapshots(latest, next, auth.viewer.login),
      settings.notifications,
      normalizePrLocal(await getItem('prLocal')),
    );
  }
  return true;
}

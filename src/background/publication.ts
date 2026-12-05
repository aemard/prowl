/** A poll's progressive publications: each stored, diffed, badged and notified as it lands. */
import { carryCiOutcomes } from '../lib/diff/checkTransitions';
import { carrySettledChecks, diffSnapshots, unemitted } from '../lib/diff/diffSnapshots';
import { lastReadMergeFacts, unreadMergeFacts } from '../lib/github/fetchMergeState';
import type { FetchResult } from '../lib/github/fetchPullRequests';
import type { AuthState, PollState, PrEvent, Settings, Snapshot } from '../lib/model';
import { jsonEqual } from '../lib/storage/guards';
import { baselineSeenFacts, normalizePrLocal, updatePrLocal } from '../lib/storage/prLocal';
import { withSignedIn } from '../lib/storage/session';
import { getItem, setItems } from '../lib/storage/storage';
import { lowBudgetUntil } from '../lib/time/backoff';
import { updateBadge } from './badge';
import { notifyEvents, pollNotices } from './notifier';
import { iso } from './pollState';

/**
 * `fetchedAt` is when the poll started, not when it ended. A PR that GitHub changed during the
 * poll, after its section was searched, is newer than that, so it still arrives next poll
 * (`seenUntil`). This holds even when a later section read another PR changed after the start.
 */
export function snapshotOf(
  auth: AuthState,
  previous: Snapshot | null,
  fetched: FetchResult,
  fetchedAt: string,
): Snapshot {
  return {
    fetchedAt,
    viewer: auth.viewer,
    pullRequests: fetched.pullRequests,
    sections: fetched.sections,
    sectionCoverage: fetched.sectionCoverage,
    sectionScopes: fetched.sectionScopes,
    sectionsPending: fetched.sectionsPending,
    sectionErrors: fetched.sectionErrors,
    teamRequests: fetched.teamRequests,
    mergeStateAt: fetched.mergeStateAt,
    mergeStateDue: fetched.mergeStateDue,
    mergeUnread: unreadMergeFacts(fetched, previous),
    mergeLastRead: lastReadMergeFacts(fetched, previous),
    ciOutcomes: carryCiOutcomes(previous, fetched.pullRequests),
    settledChecks: carrySettledChecks(previous, fetched.pullRequests),
  };
}

/**
 * What only the next poll reads (to diff and to pick merge reads), never the panel or the badge.
 * `finishPoll` stores all of it, and a worker that stops mid-poll leaves an earlier publication:
 * a baseline every poll must already cope with.
 */
const BOOKKEEPING = [
  'mergeStateAt',
  'mergeStateDue',
  'mergeUnread',
  'mergeLastRead',
  'ciOutcomes',
  'settledChecks',
  'sectionScopes',
] as const satisfies readonly (keyof Snapshot)[];

/** `snapshot` as the panel and the badge see it, copied: the fetch goes on mutating its parts. */
function onScreen(snapshot: Snapshot): Partial<Snapshot> {
  const shown: Partial<Snapshot> = { ...snapshot };
  for (const key of BOOKKEEPING) delete shown[key];
  return structuredClone(shown);
}

/**
 * The poll's publications: each is stored, then tells what changed, repaints the badge and
 * notifies.
 *
 * - It tells what changed since the poll's baseline (`previous`) that no earlier publication
 *   told (`unemitted`).
 * - It keeps the baseline's `fetchedAt` until `finishPoll`. The list is only as fresh as its last
 *   complete read: for the freshness gates, the header, and the next poll's baseline should this
 *   one fail.
 * - GitHub answered, so it ends the earlier failures and their backoff. A backoff left without
 *   its error would read as a rate-limit wait (`rateLimitWaitEnd`): the panel's reads would be
 *   refused now, and every poll too if the worker stopped before `finishPoll`. No real wait is
 *   lost, as no poll runs during one. The budget it read is stored with its own wait
 *   (`lowBudgetUntil`).
 * - `state()` is what a later failure of this poll counts from: the latest budget, and no failures
 *   once a publication landed. ponytail: the budget of reads after the last publication (a
 *   section's later pages) is not in it.
 */
export function progressPublisher({
  auth,
  previous,
  attempt,
  settings,
  now,
}: {
  auth: AuthState;
  previous: Snapshot | null;
  attempt: PollState;
  settings: Settings;
  now: number;
}) {
  let state = attempt;
  let stored = previous && onScreen(previous);
  const events: PrEvent[] = [];
  const emitted = new Set<string>();
  const notices = pollNotices();
  const publish = async (fetched: FetchResult, mergePending: string[]) => {
    await withSignedIn(auth, async () => {
      if (previous) await updatePrLocal((state) => baselineSeenFacts(state, previous.pullRequests));
      // ponytail: without a baseline (first poll) a publication is dated as the poll; a failure
      // backs off.
      const next = snapshotOf(
        auth,
        previous,
        fetched,
        previous?.fetchedAt ?? new Date(now).toISOString(),
      );
      const changes = unemitted(diffSnapshots(previous, next, auth.viewer.login), emitted);
      const rateLimit = fetched.rateLimit ?? state.rateLimit;
      const nextAllowedAt = iso(lowBudgetUntil(now, rateLimit));
      state = { ...attempt, rateLimit, consecutiveFailures: 0 };
      // A publication that changes nothing on screen (a merge read that confirmed the facts) is
      // not stored: each write is the whole list, and wakes every open panel.
      const shown = onScreen(next);
      const unchanged = jsonEqual(stored, shown);
      stored = shown;
      await setItems({
        snapshot: unchanged ? undefined : next,
        pollState: { ...state, mergePending, lastError: null, nextAllowedAt },
      });
      events.push(...changes);
      await updateBadge();
      await notifyEvents(
        changes,
        settings.notifications,
        normalizePrLocal(await getItem('prLocal')),
        notices,
      );
    });
  };
  return { events, publish, state: () => state };
}

/** A poll's progressive publications: each stored, diffed, badged and notified as it lands. */
import { carryCiOutcomes } from '../lib/diff/checkTransitions';
import { carrySettledChecks, diffSnapshots } from '../lib/diff/diffSnapshots';
import { lastKnownMergeFacts, unreadMergeFacts } from '../lib/github/fetchMergeState';
import type { FetchResult } from '../lib/github/fetchPullRequests';
import type { AuthState, PollState, PrEvent, Settings, Snapshot } from '../lib/model';
import { baselineSeenFacts, normalizePrLocal, updatePrLocal } from '../lib/storage/prLocal';
import { withSignedIn } from '../lib/storage/session';
import { getItem, setItems } from '../lib/storage/storage';
import { lowBudgetUntil } from '../lib/time/backoff';
import { updateBadge } from './badge';
import { notifyEvents, pollNotices } from './notifier';
import { iso } from './pollState';

/**
 * `fetchedAt` is when the poll started: a PR its search missed because GitHub changed it while
 * the poll ran is newer than that, so it still arrives next poll (`seenUntil`), even when a later
 * section read one changed after it.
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
    ciOutcomes: carryCiOutcomes(previous, fetched.pullRequests),
    settledChecks: carrySettledChecks(previous, fetched.pullRequests),
  };
}

/**
 * Stores each progressive publication, diffed against the one before as arrivals to the poll's
 * baseline, and its merge facts where the poll reset them (`lastKnownMergeFacts`).
 * A publication keeps the baseline's `fetchedAt` until the poll completes
 * (`finishPoll`): the list is only as fresh as its last complete read, for the freshness gates,
 * the header and the next poll's baseline should this one fail. GitHub answered, so it ends the
 * previous failure and its backoff: a backoff left in place without its error would read as a
 * rate-limit wait (`rateLimitWaitEnd`), refusing the panel's reads now, and every poll should
 * the worker stop before `finishPoll`. No poll runs during a rate-limit wait, so none is lost.
 * The budget it read is stored with its wait (`lowBudgetUntil`), and `rateLimit()` gives it to a
 * failure. ponytail: reads after the last publication (a section's later page) are not counted.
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
  let published = previous;
  let { rateLimit } = attempt;
  const events: PrEvent[] = [];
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
      const changes =
        published && previous
          ? diffSnapshots(
              lastKnownMergeFacts(published, previous),
              next,
              auth.viewer.login,
              previous,
            )
          : [];
      rateLimit = fetched.rateLimit ?? rateLimit;
      const nextAllowedAt = iso(lowBudgetUntil(now, rateLimit));
      await setItems({
        snapshot: next,
        pollState: { ...attempt, mergePending, rateLimit, lastError: null, nextAllowedAt },
      });
      // Clone the baseline: fetchPullRequests enriches its result in place after each batch.
      published = structuredClone(next);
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
  return { events, publish, rateLimit: () => rateLimit };
}

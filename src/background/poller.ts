/**
 * Background polling: single-flight polls, each asked for a `PollReason` that the cadence policy
 * (`pollVerdict`) admits or skips. Nothing that matters lives in memory (the worker can stop at
 * any time): the schedule is the alarms, everything else is `pollState` and `snapshot` in storage.
 */
import { carryCiOutcomes } from '../lib/diff/checkTransitions';
import { carrySettledChecks, diffSnapshots, seenUntil } from '../lib/diff/diffSnapshots';
import { env } from '../lib/env';
import { createGitHubClient } from '../lib/github/client';
import { lastKnownMergeFacts } from '../lib/github/fetchMergeState';
import { type FetchResult, fetchPullRequests } from '../lib/github/fetchPullRequests';
import { discoverTeams, teamsDue } from '../lib/github/teams';
import { setLanguage } from '../lib/i18n';
import type {
  AuthState,
  PollReason,
  PollState,
  PrEvent,
  RateLimit,
  Snapshot,
  TeamsState,
} from '../lib/model';
import {
  baselineSeenFacts,
  forgetSeenFacts,
  normalizePrLocal,
  pruneExpired,
  updatePrLocal,
} from '../lib/storage/prLocal';
import { SESSION_LOCK, sameLogin, withSignedIn } from '../lib/storage/session';
import { normalizeSettings } from '../lib/storage/settings';
import {
  getItem,
  getItems,
  removeItems,
  setItem,
  setItems,
  withLock,
} from '../lib/storage/storage';
import { lowBudgetUntil } from '../lib/time/backoff';
import { isExplicit, isTrailing, pollVerdict } from '../lib/time/cadence';
import { clearBadge, updateBadge } from './badge';
import { clearMergePriority, mergePriority } from './mergeState';
import { forgetNotified, notifyEvents } from './notifier';
import {
  clearAlarms,
  IDLE,
  INBOX_STATE,
  iso,
  recordPollFailure,
  scheduleAlarms,
} from './pollState';

export { refreshMergeState, setMergePriority } from './mergeState';

/** What a poll that ran produced: the stored snapshot and the changes since the previous one. */
export interface PollResult {
  snapshot: Snapshot;
  events: PrEvent[];
}

/**
 * After sign-out: nothing scheduled, no poll state, no badge, no notifications. Removing
 * `auth` and `snapshot` is the panel's job.
 */
export async function clearSignedOut(): Promise<void> {
  await withLock(SESSION_LOCK, async () => {
    if (await getItem('auth')) return;
    await forgetSeenFacts();
    clearMergePriority();
    const shown = await chrome.notifications.getAll();
    await Promise.all([
      clearAlarms(),
      removeItems('pollState'),
      clearBadge(),
      forgetNotified(),
      chrome.storage.session.remove(INBOX_STATE),
      ...Object.keys(shown).map((id) => chrome.notifications.clear(id)),
    ]);
  });
}

/** What `runPoll` resolves to when it asked GitHub nothing: the cadence policy or a sign-out. */
const SKIPPED = 'skipped';
type Run = PollResult | null | typeof SKIPPED;

let current: Promise<Run> | null = null;
let queued: Promise<PollResult | null> | null = null;
let queuedReason: PollReason | null = null;
let queuedTeams = false;

/** The reason a shared trailing poll runs for: an explicit one wins, then news from the inbox. */
const stronger = (a: PollReason | null, b: PollReason): PollReason =>
  a === null || isExplicit(b) || (!isExplicit(a) && b === 'inbox') ? b : a;

const ran = (run: Run) => (run === SKIPPED ? null : run);

/**
 * Polls GitHub when signed in and the cadence policy admits `reason` (see `pollVerdict`: a
 * rejected token, a backoff, a rate-limit wait or a list fresh enough for that reason skip it);
 * `refreshTeams` discovers the viewer's teams again even when they are not due. Ordinary reasons
 * share the poll in flight, and ask again once if it skipped (a Refresh during an alarm's poll
 * of a fresh list); trailing ones (`isTrailing`: inbox news, a change) and team refreshes share
 * one poll after it, which reads the latest configuration. Resolves to null when the poll was
 * skipped, failed (see `pollState.lastError`) or was dropped by a sign-out; never rejects.
 */
export function poll({
  reason = 'schedule',
  refreshTeams = false,
}: {
  reason?: PollReason;
  refreshTeams?: boolean;
} = {}): Promise<PollResult | null> {
  if (current && (isTrailing(reason) || refreshTeams)) {
    queuedReason = stronger(queuedReason, reason);
    queuedTeams ||= refreshTeams;
    queued ??= current.then(() => {
      const next = { reason: queuedReason ?? reason, refreshTeams: queuedTeams };
      queuedReason = null;
      queuedTeams = false;
      queued = null;
      return poll(next);
    });
    return queued;
  }
  const shared = current !== null;
  return start(reason, refreshTeams)
    .then((run) => (run === SKIPPED && shared ? start(reason, refreshTeams) : run))
    .then(ran);
}

function start(reason: PollReason, refreshTeams: boolean): Promise<Run> {
  current ??= withLock('prowl:poll', () => runPoll(reason, refreshTeams))
    .catch((error: unknown) => {
      console.error('Prowl: poll failed', error);
      return null;
    })
    .finally(() => {
      current = null;
    });
  return current;
}

async function preparePoll(reason: PollReason) {
  const stored = await getItems(['auth', 'pollState', 'settings', 'teams', 'prLocal', 'snapshot']);
  const { auth } = stored;
  if (!auth) {
    await withLock(SESSION_LOCK, async () => {
      if (!(await getItem('auth'))) await clearAlarms();
    });
    return null;
  }
  const { mergePending: _pending, ...state } = stored.pollState ?? IDLE;
  const settings = normalizeSettings(stored.settings);
  await setLanguage(settings.language);
  const now = Date.now();
  // Another account's snapshot is no baseline, and its PRs are not this account's business.
  const previous = sameLogin(stored.snapshot?.viewer.login, auth.viewer.login)
    ? (stored.snapshot ?? null)
    : null;
  const verdict = pollVerdict(
    reason,
    state,
    previous?.fetchedAt ?? null,
    settings.pollIntervalMinutes,
    now,
  );
  // A rejected token cleared the alarms: only an explicit poll (re-auth, Refresh) tries again.
  if (!verdict.run && verdict.why === 'unauthorized') return null;
  const active = await withSignedIn(auth, async () => {
    await scheduleAlarms(settings.pollIntervalMinutes);
    return true;
  });
  if (!active) return preparePoll(reason);
  if (!verdict.run) {
    // In flight here means a worker stopped mid-poll: no other poll runs beside this one.
    if (state.inFlight)
      await withSignedIn(auth, () => setItem('pollState', { ...state, inFlight: false }));
    return null;
  }
  const attempt: PollState = { ...state, lastAttemptAt: iso(now), inFlight: true };
  if (
    !(await withSignedIn(auth, async () => {
      await setItem('pollState', attempt);
      return true;
    }))
  )
    return preparePoll(reason);
  return { stored, auth, state, settings, now, attempt, previous };
}

type PollAttempt = NonNullable<Awaited<ReturnType<typeof preparePoll>>>;

/**
 * `fetchedAt` is when the poll started: a PR its search missed because GitHub changed it while
 * the poll ran is newer than that, so it still arrives next poll (`seenUntil`), even when a later
 * section read one changed after it.
 */
function snapshotOf(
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
    ciOutcomes: carryCiOutcomes(previous, fetched.pullRequests),
    settledChecks: carrySettledChecks(previous, fetched.pullRequests),
  };
}

/**
 * Stores each progressive publication, diffed against the one before with the arrival cut-off of
 * the poll's baseline, and its merge facts where the poll reset them (`lastKnownMergeFacts`).
 * A publication keeps the baseline's `fetchedAt` until the poll completes
 * (`finishPoll`): the list is only as fresh as its last complete read, for the freshness gates,
 * the header and the next poll's baseline should this one fail. GitHub answered, so it ends the
 * previous failure and its backoff: a backoff left in place without its error would read as a
 * rate-limit wait (`rateLimitWaitEnd`), refusing the panel's reads now, and every poll should
 * the worker stop before `finishPoll`. No poll runs during a rate-limit wait, so none is lost.
 * The budget it read is stored with its wait (`lowBudgetUntil`), and `rateLimit()` gives it to a
 * failure. ponytail: reads after the last publication (a section's later page) are not counted.
 */
function progressPublisher({ auth, previous, attempt, settings, now }: PollAttempt) {
  let published = previous;
  let { rateLimit } = attempt;
  const since = previous ? seenUntil(previous) : 0;
  const events: PrEvent[] = [];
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
          ? diffSnapshots(lastKnownMergeFacts(published, previous), next, auth.viewer.login, since)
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
      );
    });
  };
  return { events, publish, rateLimit: () => rateLimit };
}

async function runPoll(reason: PollReason, refreshTeams = false): Promise<Run> {
  const prepared = await preparePoll(reason);
  if (!prepared) return SKIPPED;
  const { stored, auth, state, settings, now, attempt, previous } = prepared;
  const { events, publish, rateLimit: published } = progressPublisher(prepared);
  let rateLimit = state.rateLimit;
  let { teams } = stored;
  // Discovered at sign-in (the panel drops the stored teams), when due, or on request.
  const discover = refreshTeams || teamsDue(teams, auth.viewer.login, now);
  let snapshot: Snapshot;
  try {
    const client = createGitHubClient({ token: auth.token, apiUrl: env.apiUrl });
    if (discover) teams = await discoverTeams(client, auth, teams, now);
    const fetched = await fetchPullRequests(
      client,
      settings,
      previous,
      teams,
      normalizePrLocal(stored.prLocal),
      publish,
      mergePriority,
    );
    rateLimit = fetched.rateLimit ?? rateLimit;
    snapshot = snapshotOf(auth, previous, fetched, new Date(now).toISOString());
  } catch (error) {
    const handled = await withSignedIn(auth, async () => {
      const latest = { ...attempt, rateLimit: published() };
      await recordPollFailure(error, latest, now, settings.pollIntervalMinutes);
      return true;
    });
    return handled ? null : restartOrStop(reason);
  }
  const finished = await withSignedIn(auth, async () => {
    await finishPoll(prepared, snapshot, discover ? teams : undefined, rateLimit);
    return true;
  });
  if (!finished) return restartOrStop(reason);
  // Every progressive publication has already updated the badge and delivered its events.
  return { snapshot, events };
}

async function finishPoll(
  { attempt, now }: PollAttempt,
  snapshot: Snapshot,
  teams: TeamsState | undefined,
  rateLimit: RateLimit | null,
): Promise<void> {
  await setItems({
    snapshot,
    // Stored with the snapshot so a sign-out during the poll leaves no team list behind.
    teams,
    pollState: {
      ...attempt,
      lastSuccessAt: snapshot.fetchedAt,
      nextAllowedAt: iso(lowBudgetUntil(now, rateLimit)),
      consecutiveFailures: 0,
      rateLimit,
      lastError: null,
      inFlight: false,
    },
  });
  // Absence from a bounded search is not closure. Only discard choices for confirmed closed
  // PRs; snoozes expire by date even if a PR is outside the current search scope.
  const closed = new Set(
    Object.values(snapshot.pullRequests)
      .filter((pr) => pr.state !== 'open')
      .map((pr) => pr.id),
  );
  await updatePrLocal((state) =>
    pruneExpired(
      state,
      Date.now(),
      [
        ...new Set([
          ...Object.keys(state.muted),
          ...Object.keys(state.snoozed),
          ...Object.keys(state.seen),
          ...Object.keys(state.seenFacts ?? {}),
        ]),
      ].filter((id) => !closed.has(id)),
    ),
  );
}

/** The poll's account is gone: start over for whoever signed in, or clean up after sign-out. */
async function restartOrStop(reason: PollReason): Promise<Run> {
  if (await getItem('auth')) return runPoll(reason);
  await clearSignedOut();
  return null;
}

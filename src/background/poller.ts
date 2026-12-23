import { env } from '../lib/env';
import { createGitHubClient } from '../lib/github/client';
import { fetchPullRequests } from '../lib/github/fetchPullRequests';
import { discoverTeams, teamsDue } from '../lib/github/teams';
import { setLanguage } from '../lib/i18n';
import type { PollReason, PollState, PrEvent, RateLimit, Snapshot, TeamsState } from '../lib/model';
import {
  forgetOldSeen,
  forgetSeenFacts,
  normalizePrLocal,
  pruneExpired,
  updatePrLocal,
} from '../lib/storage/prLocal';
import { forgetNotifications, SESSION_LOCK, withSignedIn } from '../lib/storage/session';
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
import { clearBadge } from './badge';
import { clearMergePriority, mergePriority } from './mergeState';
import {
  clearAlarms,
  IDLE,
  INBOX_STATE,
  iso,
  ownSnapshot,
  recordPollFailure,
  scheduleAlarms,
} from './pollState';
import { progressPublisher, snapshotOf } from './publication';

export { refreshMergeState, setMergePriority } from './mergeState';

/** What a poll that ran produced: the stored snapshot and the changes since the previous one. */
interface PollResult {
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
    await Promise.all([
      clearAlarms(),
      removeItems('pollState'),
      clearBadge(),
      forgetNotifications(),
      chrome.storage.session.remove(INBOX_STATE),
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
 * Polls GitHub when signed in and `pollVerdict` admits `reason`: a rejected token, a backoff, a
 * rate-limit wait or a list fresh enough for that reason skip it. `refreshTeams` discovers the
 * viewer's teams again even when they are not due.
 *
 * One poll runs at a time. Ordinary reasons share the poll in flight, and ask once more if it
 * skipped (a Refresh during an alarm's poll of a fresh list). Trailing reasons (`isTrailing`:
 * inbox news, a change) and team refreshes need newer data than that poll read, so they share
 * one poll after it, which also reads the latest settings.
 *
 * Resolves to null when the poll skipped, failed (see `pollState.lastError`) or was dropped by a
 * sign-out. Never rejects.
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
  const previous = ownSnapshot(stored.snapshot, auth);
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

async function runPoll(reason: PollReason, refreshTeams = false): Promise<Run> {
  const prepared = await preparePoll(reason);
  if (!prepared) return SKIPPED;
  const { stored, auth, state, settings, now, previous } = prepared;
  const { events, publish, state: published } = progressPublisher(prepared);
  let rateLimit = state.rateLimit;
  let { teams } = stored;
  // Discovered at sign-in (the panel drops the stored teams), when due, or on request.
  const discover = refreshTeams || teamsDue(teams, auth.viewer.login, now);
  let snapshot: Snapshot;
  try {
    const client = createGitHubClient({ token: auth.token, apiUrl: env.apiUrl });
    if (discover) teams = await discoverTeams(client, auth, teams, now);
    const fetched = await fetchPullRequests(client, settings, {
      previous,
      teams,
      local: normalizePrLocal(stored.prLocal),
      onProgress: publish,
      priorityIds: mergePriority,
      viewerLogin: auth.viewer.login,
    });
    rateLimit = fetched.rateLimit ?? rateLimit;
    snapshot = snapshotOf(auth, previous, fetched, new Date(now).toISOString());
  } catch (error) {
    const handled = await withSignedIn(auth, async () => {
      await recordPollFailure(error, published(), now, settings.pollIntervalMinutes);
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
  // Absence from a bounded search is not closure: only PRs confirmed closed lose their choices.
  // Snoozes still expire by date, in the search scope or not.
  const closed = new Set(
    Object.values(snapshot.pullRequests)
      .filter((pr) => pr.state !== 'open')
      .map((pr) => pr.id),
  );
  await updatePrLocal((state) =>
    pruneExpired(
      forgetOldSeen(state, Date.now(), snapshot.pullRequests),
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

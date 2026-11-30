/**
 * Near-real-time news between polls, from the `inbox` alarm (every minute). It only asks for
 * polls; whether one runs is the cadence policy's call (`pollVerdict`), like every other trigger.
 * - a conditional read of the notifications inbox (`checkInbox`), no more often than GitHub's
 *   `X-Poll-Interval` and only on a list at least a minute old (`inboxDue`); a pull request
 *   thread updated since the last check, in a repository the list shows or for a reason a
 *   section searches, asks for an `inbox` poll. Off for tokens that cannot read the inbox
 *   (fine-grained ones, or a 403/404) for the browser session.
 * - while CI runs on one of the viewer's own listed pull requests that changed in the last hour
 *   (`ciWatched`), a `ci` poll every 2 minutes, so a red or green build shows up quickly
 *   (third-party CI never reaches the inbox).
 * Also a `focus` poll when Chrome comes back to the foreground.
 */
import { env } from '../lib/env';
import { createGitHubClient } from '../lib/github/client';
import { GitHubError } from '../lib/github/errors';
import { checkInbox, listedRepos } from '../lib/github/notifications';
import { setLanguage } from '../lib/i18n';
import type { AuthState } from '../lib/model';
import { withSignedIn } from '../lib/storage/session';
import { normalizeSettings } from '../lib/storage/settings';
import { getItem, getItems, withLock } from '../lib/storage/storage';
import { isWaiting, rateLimitedUntil } from '../lib/time/backoff';
import { ciWatched, inboxDue, pollVerdict } from '../lib/time/cadence';
import { poll } from './poller';
import { clearAlarms, IDLE, INBOX_STATE, iso, ownSnapshot, recordPollFailure } from './pollState';

const MINUTE = 60_000;

/**
 * `chrome.storage.session` key `inbox`: GitHub's `Last-Modified` of the last answer, when the
 * next check may run (`X-Poll-Interval` after the last one), and whether the lane is off, for
 * the sign-in `signIn` names (`auth.createdAt`). Another sign-in (an account or token switched
 * without a sign-out in between) starts afresh: its token may read the inbox, and the previous
 * account's `Last-Modified` says nothing of its own.
 */
type InboxState = {
  lastModified: string | null;
  nextAt?: string | null;
  off?: true;
  signIn?: string;
};

async function readState(auth: AuthState): Promise<InboxState | undefined> {
  const stored = (await chrome.storage.session.get<{ [INBOX_STATE]?: InboxState }>(INBOX_STATE))[
    INBOX_STATE
  ];
  return stored?.signIn === auth.createdAt ? stored : undefined;
}

const saveState = (auth: AuthState, state: InboxState) =>
  chrome.storage.session.set({ [INBOX_STATE]: { ...state, signIn: auth.createdAt } });

interface LaneContext {
  auth: AuthState;
  interval: number;
  /** When the alarm was due: `X-Poll-Interval` counts from there, so alarm jitter never skips. */
  at: number;
}

/** `repos`: those the list shows (`listedRepos`), where any pull request thread is news. */
async function inboxChanged(
  { auth, interval, at }: LaneContext,
  repos: ReadonlySet<string>,
): Promise<boolean> {
  if (auth.tokenType === 'fine_grained') return false;
  const stored = await readState(auth);
  // `isWaiting` ignores a wait over an hour long: the clock went back since it was stored.
  if (stored?.off || isWaiting(stored?.nextAt ?? null, at)) return false;
  try {
    const client = createGitHubClient({ token: auth.token, apiUrl: env.apiUrl });
    const { changed, lastModified, pollSeconds } = await checkInbox(
      client,
      stored?.lastModified ?? null,
      repos,
    );
    await saveState(auth, { lastModified, nextAt: iso(at + pollSeconds * 1000) });
    return changed;
  } catch (error) {
    if (!(error instanceof GitHubError)) throw error;
    await laneFailed(error, { auth, interval, at }, stored?.lastModified ?? null);
    return false;
  }
}

/**
 * The inbox check failed. A token without inbox access stops asking for this browser session. A
 * rate limit backs off only the lane: `/notifications` spends the REST budget, polls the GraphQL
 * one (separate pools). A rejected token holds every poll, as if a poll had met it: recorded on
 * the poll state as it is under the poll lock, since a poll may have finished during the read.
 */
async function laneFailed(error: GitHubError, lane: LaneContext, lastModified: string | null) {
  const { auth, interval } = lane;
  if (['forbidden', 'not_found'].includes(error.kind))
    await saveState(auth, { lastModified: null, off: true });
  if (error.kind === 'rate_limited') {
    const now = Date.now();
    const until = rateLimitedUntil(now, error) ?? now + MINUTE;
    await saveState(auth, { lastModified, nextAt: iso(until) });
  }
  if (error.kind === 'unauthorized')
    await withLock('prowl:poll', async () => {
      await withSignedIn(auth, async () => {
        const state = (await getItem('pollState')) ?? IDLE;
        await recordPollFailure(error, state, Date.now(), interval);
      });
    });
}

/** Runs on the `inbox` alarm (`at`: its scheduled time). Never rejects. */
export async function checkFastLane(at = Date.now()): Promise<void> {
  try {
    const { auth, snapshot, pollState, settings } = await getItems([
      'auth',
      'snapshot',
      'pollState',
      'settings',
    ]);
    if (!auth) return;
    const state = pollState ?? IDLE;
    const { pollIntervalMinutes: interval, language } = normalizeSettings(settings);
    // A failure it stores is worded in the chosen language.
    await setLanguage(language);
    // Ask GitHub nothing while no poll may run; a rejected token also stops this alarm (it
    // outlived the poll alarm on versions that cleared only that one).
    const verdict = pollVerdict('inbox', state, null, interval, Date.now());
    if (!verdict.run) {
      if (verdict.why === 'unauthorized') await withSignedIn(auth, clearAlarms);
      return;
    }
    const own = ownSnapshot(snapshot, auth) ?? undefined;
    // A poll just ran: read the inbox at a later alarm (a `ci` poll waits longer still).
    if (!inboxDue(own?.fetchedAt ?? null, Date.now())) return;
    const lane = { auth, interval, at };
    if (await inboxChanged(lane, listedRepos(own))) await poll({ reason: 'inbox' });
    else if (ciWatched(own, Date.now())) await poll({ reason: 'ci' });
  } catch (error) {
    console.error('Prowl: the fast lane failed', error);
  }
}

/**
 * A Chrome window got focus: a `focus` poll, when the list is older than the interval. Focus
 * changes come often, so the verdict is first taken from one storage read, without the poll's
 * locks and preparation; `poll` takes it again under its lock.
 */
export async function onChromeFocused(windowId: number): Promise<void> {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  const { auth, snapshot, pollState, settings } = await getItems([
    'auth',
    'snapshot',
    'pollState',
    'settings',
  ]);
  if (!auth) return;
  const fetchedAt = ownSnapshot(snapshot, auth)?.fetchedAt ?? null;
  const interval = normalizeSettings(settings).pollIntervalMinutes;
  if (pollVerdict('focus', pollState ?? IDLE, fetchedAt, interval, Date.now()).run)
    await poll({ reason: 'focus' });
}

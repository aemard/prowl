/**
 * What the status banner says about the last poll, or about a token that expires soon. Pure: the
 * component only renders it.
 */
import { countMessage, t } from '../../lib/i18n';
import type { PollState } from '../../lib/model';
import { isWaiting, lowBudgetWait } from '../../lib/time/backoff';
import { formatClock, formatRelativeTime } from '../../lib/time/relative';

export type BannerKind =
  | 'unauthorized'
  | 'rate_limited'
  | 'offline'
  | 'error'
  | 'stale'
  | 'expiring';

interface Banner {
  kind: BannerKind;
  tone: 'danger' | 'warning';
  /** What happened and, where it helps, when Prowl tries again. */
  title: string;
  /** Why, in plain words, or what the user can do about it. Empty when the title says it all. */
  detail: string;
  /** GitHub's own message behind `detail`, for its tooltip; absent when `detail` is it. */
  raw?: string;
  /** Which list is on screen, by its age; empty without a snapshot. */
  age: string;
  /** `reauthenticate` opens the sign-in screen, `retry` forces a poll; null: nothing to do. */
  action: { type: 'reauthenticate' | 'retry'; label: string } | null;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A token GitHub says expires within this many days gets a banner. */
const EXPIRY_WARNING_DAYS = 7;
/** With no error to explain it, a snapshot older than this many poll intervals is stale. */
const STALE_INTERVALS = 5;
const STALE_MIN_MS = 10 * MINUTE;

const RETRY = {
  type: 'retry',
  get label() {
    return t('retry');
  },
} as const;

/**
 * The banner for the stored poll state, or null when all is well. `fetchedAt` is the snapshot's:
 * an error never hides the data on screen, the banner only says how old it is.
 */
export function describeStatus(
  poll: PollState | undefined,
  fetchedAt: string | undefined,
  intervalMinutes: number,
  now: number,
): Banner | null {
  if (!poll) return null;
  // Every problem leaves the list on screen: say which one, so its age is never a guess.
  const age = fetchedAt ? t('bannerListAge', formatRelativeTime(fetchedAt, now)) : '';
  const waiting = isWaiting(poll.nextAllowedAt, now);
  const until = poll.nextAllowedAt ? Date.parse(poll.nextAllowedAt) : 0;
  const retrying = waiting
    ? t('retryingInMin', Math.max(1, Math.ceil((until - now) / MINUTE)))
    : t('retryingSoon');
  const error = poll.lastError;

  // Low on points: every poll waits for the reset (`rateLimitWaitEnd`), so that is the news,
  // even after a failure of another kind; a rate limit or a rejected token says more.
  const budgetReset = lowBudgetWait(poll.rateLimit, now);
  if (budgetReset !== null && error?.kind !== 'unauthorized' && error?.kind !== 'rate_limited') {
    return {
      kind: 'rate_limited',
      tone: 'warning',
      title: t('githubRateLimitAlmostUsedUp'),
      detail: t('refreshingResumesAt', formatClock(budgetReset)),
      age,
      action: null,
    };
  }
  if (error) return describePollError(error, waiting, until, retrying, age);
  return describeStale(poll, fetchedAt, intervalMinutes, now, age);
}

function describeStale(
  poll: PollState,
  fetchedAt: string | undefined,
  intervalMinutes: number,
  now: number,
  age: string,
): Banner | null {
  const limit = Math.max(STALE_MIN_MS, STALE_INTERVALS * intervalMinutes * MINUTE);
  if (!fetchedAt || poll.inFlight || now - Date.parse(fetchedAt) <= limit) return null;
  return {
    kind: 'stale',
    tone: 'warning',
    title: t('pullRequestsMayBeOutOfDate'),
    detail: '',
    age,
    action: { type: 'retry', label: t('refreshNow') },
  };
}

function describePollError(
  error: NonNullable<PollState['lastError']>,
  waiting: boolean,
  until: number,
  retrying: string,
  age: string,
): Banner {
  switch (error.kind) {
    case 'unauthorized':
      return {
        kind: 'unauthorized',
        tone: 'danger',
        title: t('yourGithubTokenWasRevokedOrExpired'),
        detail: t('prowlStoppedRefreshingSignInAgainToContinue'),
        age,
        action: { type: 'reauthenticate', label: t('signInAgain') },
      };
    case 'rate_limited':
      return {
        kind: 'rate_limited',
        tone: 'warning',
        title: waiting ? t('rateLimitedUntil', formatClock(until)) : t('githubRateLimitHasReset'),
        detail: waiting
          ? t('githubIsLimitingProwlSRequestsSoRefreshingIs')
          : t('prowlRefreshesAgainShortly'),
        age,
        action: waiting ? null : RETRY,
      };
    case 'network':
      return {
        kind: 'offline',
        tone: 'warning',
        title: t('offlineRetryTitle', retrying),
        detail: t('bannerCheckConnection'),
        age,
        action: RETRY,
      };
    default: {
      const detail = plainError(error);
      return {
        kind: 'error',
        tone: 'danger',
        title: t('githubError', retrying),
        detail,
        ...(detail === error.message ? {} : { raw: error.message }),
        age,
        action: RETRY,
      };
    }
  }
}

/**
 * What a failed poll means, in words: GitHub's own message is a raw "Server Error" or a GraphQL
 * error in English. A failure with no HTTP status is Prowl's own sentence, already plain.
 */
function plainError({ kind, message, status }: NonNullable<PollState['lastError']>): string {
  if (kind === 'forbidden') return t('bannerForbidden');
  if (kind === 'not_found') return t('bannerNotFound');
  if (kind === 'graphql' || kind === 'validation') return t('bannerRequestRefused');
  if (status === undefined) return message;
  return t('bannerGithubTrouble', String(status));
}

/**
 * A week before GitHub stops accepting the token, a banner that says when and leads to the sign-in
 * screen, so a new token replaces it before the list stops refreshing. Null otherwise: no known
 * expiry, or already past it (the next poll's 401 then says so).
 */
export function describeTokenExpiry(
  expiresAt: string | null | undefined,
  now: number,
): Banner | null {
  const left = expiresAt ? Date.parse(expiresAt) - now : Number.NaN;
  if (!(left > 0 && left <= EXPIRY_WARNING_DAYS * DAY)) return null;
  const days = Math.floor(left / DAY);
  const when = days === 0 ? t('inLessThanADay') : countMessage(days, 'inDaysOne', 'inDaysOther');
  return {
    kind: 'expiring',
    tone: 'warning',
    title: t('yourGithubTokenExpires', when),
    detail: t('createANewOneAndSignInWithIt'),
    age: '',
    action: { type: 'reauthenticate', label: t('renewToken') },
  };
}

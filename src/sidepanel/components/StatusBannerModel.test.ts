import { describe, expect, it } from 'vitest';
import { uiLocale } from '../../lib/i18n';
import type { ErrorKind, PollState } from '../../lib/model';
import { buildPollState } from '../../test/panel';
import { describeStatus, describeTokenExpiry } from './StatusBannerModel';

const NOW = Date.parse('2026-10-06T12:00:00.000Z');
const minutes = (n: number) => n * 60_000;
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();
const clock = (offsetMs: number) =>
  new Date(NOW + offsetMs).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit' });

const failed = (kind: ErrorKind, message: string, overrides: Partial<PollState> = {}) =>
  buildPollState({ lastError: { kind, message }, consecutiveFailures: 1, ...overrides });
const FETCHED = at(-minutes(14));

describe('describeStatus', () => {
  it('has nothing to say before the first poll or when all is well', () => {
    expect(describeStatus(undefined, FETCHED, 2, NOW)).toBeNull();
    expect(describeStatus(buildPollState(), at(-minutes(1)), 2, NOW)).toBeNull();
    expect(describeStatus(buildPollState(), at(-minutes(9)), 2, NOW)).toBeNull();
    expect(describeStatus(buildPollState({ inFlight: true }), undefined, 2, NOW)).toBeNull();
  });

  it('says which list is on screen by its age, even a fresh one', () => {
    const state = failed('server', 'x');
    expect(describeStatus(state, at(-30_000), 2, NOW)?.age).toBe(
      'Showing the list updated just now.',
    );
    expect(describeStatus(state, at(-minutes(1)), 2, NOW)?.age).toBe(
      'Showing the list updated 1 min ago.',
    );
    expect(describeStatus(state, undefined, 2, NOW)?.age).toBe('');
  });

  it('sends a rejected token to re-authentication, and says how old the list is', () => {
    expect(describeStatus(failed('unauthorized', 'Bad credentials'), FETCHED, 2, NOW)).toEqual({
      kind: 'unauthorized',
      tone: 'danger',
      title: 'Your GitHub token was revoked or expired',
      detail: 'Prowl stopped refreshing. Sign in again to continue.',
      age: 'Showing the list updated 14 min ago.',
      action: { type: 'reauthenticate', label: 'Sign in again' },
    });
  });

  it('names the time a rate limit ends and offers no retry while it lasts', () => {
    const state = failed('rate_limited', 'API rate limit exceeded', {
      nextAllowedAt: at(minutes(20)),
    });
    expect(describeStatus(state, FETCHED, 2, NOW)).toMatchObject({
      kind: 'rate_limited',
      tone: 'warning',
      title: `Rate limited until ${clock(minutes(20))}`,
      action: null,
    });
  });

  it('offers a retry once the rate limit has reset', () => {
    const state = failed('rate_limited', 'x', { nextAllowedAt: at(-minutes(1)) });
    expect(describeStatus(state, FETCHED, 2, NOW)).toMatchObject({
      title: 'GitHub rate limit has reset',
      action: { type: 'retry' },
    });
  });

  it('counts the minutes to the next attempt when offline, rounding up', () => {
    const offline = (nextAllowedAt: string | null) =>
      describeStatus(
        failed('network', 'Could not reach GitHub.', { nextAllowedAt }),
        FETCHED,
        2,
        NOW,
      );
    expect(offline(at(minutes(3) - 1000))).toMatchObject({
      kind: 'offline',
      title: 'Could not reach GitHub — retrying in 3 min',
      // What to do, not the title again.
      detail: 'Check your connection, or retry now.',
      action: { type: 'retry', label: 'Retry' },
    });
    expect(offline(at(5000))?.title).toBe('Could not reach GitHub — retrying in 1 min');
    // The wait is over (or there was none): the next alarm tries.
    expect(offline(at(-minutes(1)))?.title).toBe('Could not reach GitHub — retrying soon');
    expect(offline(null)?.title).toBe('Could not reach GitHub — retrying soon');
  });

  it.each<[ErrorKind, number | undefined, string]>([
    ['server', 502, 'GitHub had a problem (HTTP 502). Retry now, or wait for the next try.'],
    [
      'graphql',
      200,
      'GitHub could not answer one of Prowl’s requests. Retry now, or wait for the next try.',
    ],
    [
      'validation',
      422,
      'GitHub could not answer one of Prowl’s requests. Retry now, or wait for the next try.',
    ],
    [
      'forbidden',
      403,
      'GitHub refused a search: the token may not reach a repository or organization.',
    ],
    [
      'not_found',
      404,
      'GitHub found no repository or organization that a section searches. Check your sections.',
    ],
  ])(
    'words a %s error (HTTP %s) plainly, keeps GitHub’s message as a tooltip, with a retry',
    (kind, status, detail) => {
      const state = buildPollState({
        lastError: { kind, message: 'Server Error', status },
        consecutiveFailures: 1,
        nextAllowedAt: at(minutes(4)),
      });
      expect(describeStatus(state, undefined, 2, NOW)).toEqual({
        kind: 'error',
        tone: 'danger',
        title: 'GitHub error — retrying in 4 min',
        detail,
        raw: 'Server Error',
        age: '',
        action: { type: 'retry', label: 'Retry' },
      });
    },
  );

  it('shows its own plain sentence for a failure without an HTTP status', () => {
    const state = failed('server', 'Something went wrong while refreshing.');
    expect(describeStatus(state, undefined, 2, NOW)).toMatchObject({
      detail: 'Something went wrong while refreshing.',
    });
    expect(describeStatus(state, undefined, 2, NOW)).not.toHaveProperty('raw');
  });

  it('ignores a wait longer than an hour, which the clock going back would cause', () => {
    const state = failed('server', 'x', { nextAllowedAt: at(minutes(90)) });
    expect(describeStatus(state, FETCHED, 2, NOW)?.title).toBe('GitHub error — retrying soon');
  });

  it('marks data older than five poll intervals (at least ten minutes) as stale', () => {
    const stale = describeStatus(buildPollState(), at(-minutes(11)), 2, NOW);
    expect(stale).toMatchObject({
      kind: 'stale',
      title: 'Pull requests may be out of date',
      age: 'Showing the list updated 11 min ago.',
      action: { type: 'retry', label: 'Refresh now' },
    });
    // A long interval allows a longer gap; a refresh in flight is not "stale" yet.
    expect(describeStatus(buildPollState(), at(-minutes(40)), 10, NOW)).toBeNull();
    expect(describeStatus(buildPollState(), at(-minutes(51)), 10, NOW)?.kind).toBe('stale');
    expect(describeStatus(buildPollState({ inFlight: true }), at(-minutes(60)), 2, NOW)).toBeNull();
  });

  it('explains a pause for a nearly used up budget, which is no error', () => {
    const state = buildPollState({
      nextAllowedAt: at(minutes(30)),
      rateLimit: { limit: 5000, remaining: 40, resetAt: at(minutes(30)) },
    });
    expect(describeStatus(state, FETCHED, 2, NOW)).toMatchObject({
      kind: 'rate_limited',
      title: 'GitHub rate limit almost used up',
      detail: `Refreshing resumes at ${clock(minutes(30))}.`,
      action: null,
    });
    // Plenty left: a wait would not be about the rate limit.
    const plenty = { ...state, rateLimit: { limit: 5000, remaining: 4000, resetAt: at(0) } };
    expect(describeStatus(plenty, at(-minutes(1)), 2, NOW)).toBeNull();
  });

  it('puts the wait for a low budget before a failure of another kind', () => {
    const budget = { limit: 5000, remaining: 40, resetAt: at(minutes(30)) };
    const state = failed('server', 'Bad gateway', {
      nextAllowedAt: at(minutes(30)),
      rateLimit: budget,
    });
    // Refresh would be refused until the reset, so the banner offers none.
    expect(describeStatus(state, FETCHED, 2, NOW)).toMatchObject({
      kind: 'rate_limited',
      detail: `Refreshing resumes at ${clock(minutes(30))}.`,
      action: null,
    });
    expect(
      describeStatus(
        { ...state, lastError: { kind: 'unauthorized', message: 'x' } },
        FETCHED,
        2,
        NOW,
      )?.kind,
    ).toBe('unauthorized');
  });
});

const days = (n: number) => n * 24 * minutes(60);

describe('describeTokenExpiry', () => {
  it('says nothing without a known expiry, a week or more ahead, or once it has passed', () => {
    expect(describeTokenExpiry(undefined, NOW)).toBeNull();
    expect(describeTokenExpiry(null, NOW)).toBeNull();
    expect(describeTokenExpiry(at(days(7) + 1), NOW)).toBeNull();
    expect(describeTokenExpiry(at(0), NOW)).toBeNull();
    expect(describeTokenExpiry(at(-days(1)), NOW)).toBeNull();
    expect(describeTokenExpiry('not a date', NOW)).toBeNull();
  });

  it.each([
    [days(7), 'in 7 days'],
    [days(1) + minutes(5), 'in 1 day'],
    [minutes(90), 'in less than a day'],
  ])('warns %d ms ahead: %s, with a way to sign in again', (offset, when) => {
    expect(describeTokenExpiry(at(offset), NOW)).toEqual({
      kind: 'expiring',
      tone: 'warning',
      title: `Your GitHub token expires ${when}`,
      detail: 'Create a new one and sign in with it to keep Prowl refreshing.',
      age: '',
      action: { type: 'reauthenticate', label: 'Renew token' },
    });
  });
});

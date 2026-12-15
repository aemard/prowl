/** What a poll in flight leaves in storage, and how other reasons share it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mergeStateResponse, prNode, searchResponse } from '../../tests/fixtures/github';
import { jsonResponse } from '../../tests/fixtures/http';
import type { PollState, Snapshot } from '../lib/model';
import { setItem } from '../lib/storage/storage';
import { rateLimitWaitEnd } from '../lib/time/backoff';
import { buildPollState } from '../test/panel';
import { poll } from './poller';
import {
  at,
  github,
  later,
  MINUTE,
  NOW,
  PR,
  pollState,
  polls,
  signIn,
} from './poller.test-support';

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => vi.useRealTimers());

describe('a poll in flight after a backoff', () => {
  /** A network error backs off; then a Refresh runs, and `mid` is its state during merge reads. */
  async function refreshAfterBackoff() {
    let down = true;
    let mid: PollState | undefined;
    const requests = github(
      () => {
        if (down) throw new TypeError('Failed to fetch');
        return searchResponse([prNode()]);
      },
      undefined,
      async (ids, nodes) => {
        mid = await pollState();
        return jsonResponse({ data: mergeStateResponse(ids, nodes) });
      },
    );
    await signIn();
    await poll({ reason: 'user' });
    expect(await pollState()).toMatchObject({
      lastError: { kind: 'network' },
      nextAllowedAt: at(NOW + 4 * MINUTE),
    });
    down = false;
    await poll({ reason: 'user' });
    return { requests, mid: mid as PollState };
  }

  it('an explicit poll after a backoff leaves no rate-limit wait mid-poll', async () => {
    const { mid } = await refreshAfterBackoff();
    // The list was published: the panel's reads and the fast lane must not see a wait.
    expect(mid).toMatchObject({ inFlight: true, lastError: null, nextAllowedAt: null });
    expect(rateLimitWaitEnd(mid, Date.now())).toBeNull();
  });

  it('a worker that stopped mid-poll leaves nothing that holds the next polls', async () => {
    const { requests, mid } = await refreshAfterBackoff();
    await setItem('pollState', mid);
    await poll({ reason: 'user' });
    expect(polls(requests)).toBe(3);
    later(MINUTE);
    await poll({ reason: 'schedule' });
    expect(polls(requests)).toBe(4);
    expect(await pollState()).toMatchObject({ inFlight: false, lastError: null });
  });

  it('a failure after a publication counts from none: GitHub just answered', async () => {
    github(undefined, undefined, () => {
      throw new TypeError('Failed to fetch');
    });
    await signIn();
    await setItem(
      'pollState',
      buildPollState({ consecutiveFailures: 3, lastError: { kind: 'network', message: 'x' } }),
    );
    await poll({ reason: 'user' });
    expect(await pollState()).toMatchObject({
      consecutiveFailures: 1,
      lastError: { kind: 'network' },
      nextAllowedAt: at(NOW + 4 * MINUTE),
    });
  });
});

describe('sharing a poll in flight', () => {
  it('a Refresh during a poll that skips a fresh list still polls', async () => {
    const requests = github();
    await signIn();
    await poll({ reason: 'schedule' });
    later(30_000);
    const scheduled = poll({ reason: 'schedule' });
    const refresh = poll({ reason: 'user' });
    expect(await scheduled).toBeNull();
    expect(await refresh).toMatchObject({ events: [] });
    expect(polls(requests)).toBe(2);
  });

  it('asks again only once, and not after a poll that ran', async () => {
    const requests = github();
    await signIn();
    await poll({ reason: 'schedule' });
    later(30_000);
    // Both skip as fresh: the panel's second ask skips too, and asks no more.
    await Promise.all([poll({ reason: 'schedule' }), poll({ reason: 'panel' })]);
    expect(polls(requests)).toBe(1);
    later(MINUTE);
    await Promise.all([poll({ reason: 'schedule' }), poll({ reason: 'user' })]);
    expect(polls(requests)).toBe(2);
  });
});

describe('what a poll stores', () => {
  /** The snapshots stored by one Refresh, copied when written. */
  async function storedByRefresh(): Promise<Snapshot[]> {
    const written: Snapshot[] = [];
    const set = chrome.storage.local.set.bind(chrome.storage.local);
    const spy = vi.spyOn(chrome.storage.local, 'set').mockImplementation(((items: {
      snapshot?: Snapshot;
    }) => {
      if (items.snapshot) written.push(structuredClone(items.snapshot));
      return set(items);
    }) as typeof chrome.storage.local.set);
    await poll({ reason: 'user' });
    spy.mockRestore();
    return written;
  }

  it('skips a publication that changes nothing on screen, and stores the poll in full', async () => {
    let mergeable = 'MERGEABLE';
    github(undefined, undefined, (ids) =>
      jsonResponse({ data: mergeStateResponse(ids, [{ ...prNode(), mergeable }]) }),
    );
    await signIn();
    await poll({ reason: 'user' });
    // Past the merge facts' 15 minutes: read again, and found as they were.
    later(20 * MINUTE);
    const confirmed = await storedByRefresh();
    // "Created by me" while "Review requested" waits, then before the merge read, then the
    // complete poll: the publication after the read showed nothing new.
    expect(confirmed.map((s) => s.sectionsPending)).toEqual([
      ['review_requested'],
      undefined,
      undefined,
    ]);
    expect(confirmed.at(-1)?.mergeStateAt?.[PR]).toBe(at(Date.now()));
    later(20 * MINUTE);
    mergeable = 'CONFLICTING';
    expect(await storedByRefresh()).toHaveLength(4);
  });
});

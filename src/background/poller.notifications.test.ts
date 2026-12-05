import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { headCommit, prNode, reviewNode, searchResponse } from '../../tests/fixtures/github';
import type { CheckState } from '../lib/model';
import { defaultSettings } from '../lib/storage/settings';
import { getItem, setItem } from '../lib/storage/storage';
import { fakeChrome } from '../test/chrome';
import { BADGE_COLORS } from './badge';
import { poll } from './poller';
import {
  CHECKS,
  fail,
  github,
  later,
  MINUTE,
  NOW,
  PR,
  searchWith,
  signIn,
} from './poller.test-support';

describe('poll', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports what changed since the previous poll, across pending checks', async () => {
    let checks: CheckState = 'failure';
    github((query) => searchWith(checks)(query));
    await signIn();
    expect((await poll())?.events).toEqual([]);

    const types = async (next: CheckState) => {
      checks = next;
      later(2 * MINUTE);
      return (await poll())?.events.map(({ type }) => type);
    };
    expect(await types('pending')).toEqual([]);
    expect((await getItem('snapshot'))?.settledChecks).toEqual({ [PR]: 'failure' });
    expect(await types('success')).toEqual(['ci_passed']);
    expect(await types('pending')).toEqual([]);
    expect(await types('success')).toEqual([]);
    expect(await types('failure')).toEqual(['ci_failed', 'your_turn']);
  });

  it('notifies each recovery once and stays silent after a worker module reload', async () => {
    let checks: CheckState = 'failure';
    github((query) => searchWith(checks)(query));
    await setItem('settings', {
      ...defaultSettings(),
      notifications: { ...defaultSettings().notifications, enabled: true },
    });
    await signIn();
    await poll();
    const ids: string[] = [];
    for (const next of ['success', 'failure', 'pending', 'success'] as const) {
      checks = next;
      later(2 * MINUTE);
      await poll();
      ids.push(...fakeChrome().__state.notifications.keys());
      fakeChrome().__state.notifications.clear();
    }
    expect(new Set(ids).size).toBe(3);
    expect(ids.filter((id) => id.includes(':ci_passed:'))).toHaveLength(2);
    vi.resetModules();
    const restarted = await import('./poller');
    later(2 * MINUTE);
    await restarted.poll();
    expect(fakeChrome().__state.notifications.size).toBe(0);
  });

  it('updates the badge once the poll has stored its snapshot', async () => {
    let checks: CheckState = 'failure';
    github((query) => searchWith(checks)(query));
    await signIn();
    await poll();
    expect(fakeChrome().__state.badge).toMatchObject({ text: '1', color: BADGE_COLORS.danger });

    checks = 'success';
    later(2 * MINUTE);
    await poll();
    expect(fakeChrome().__state.badge).toMatchObject({ text: '', title: 'Prowl' });
  });

  it('leaves the badge alone when the poll fails', async () => {
    github(fail(500, 'boom'));
    await signIn();
    await chrome.action.setBadgeText({ text: '3' });
    await poll();
    expect(fakeChrome().__state.badge.text).toBe('3');
  });

  it('does not notify on the first poll after sign-in', async () => {
    github(searchWith('failure'));
    await signIn();
    expect(await poll()).toMatchObject({ events: [] });
  });

  it('notifies about what changed, once, unless the PR is muted', async () => {
    let checks: CheckState = 'pending';
    github((query) => searchWith(checks)(query));
    await setItem('settings', {
      ...defaultSettings(),
      ...(await getItem('settings')),
      notifications: { ...defaultSettings().notifications, enabled: true },
    });
    await signIn();
    await poll();
    expect(fakeChrome().__state.notifications.size).toBe(0);

    checks = 'failure';
    later(2 * MINUTE);
    await poll();
    const { notifications } = fakeChrome().__state;
    expect([...notifications.keys()]).toEqual([`${PR}:ci_failed:${'a'.repeat(40)}:1`]);
    expect([...notifications.values()][0]?.options).toMatchObject({ title: 'CI failed' });

    // A second observed failure on the same commit has its own notification.
    notifications.clear();
    for (const next of ['pending', 'failure'] as const) {
      checks = next;
      later(2 * MINUTE);
      await poll();
    }
    expect(notifications.size).toBe(1);
    expect([...notifications.keys()]).toEqual([`${PR}:ci_failed:${'a'.repeat(40)}:2`]);
    notifications.clear();

    // A muted PR is silent, and so is a type switched off.
    await setItem('prLocal', { snoozed: {}, muted: { [PR]: true }, seen: {} });
    await setItem('settings', {
      ...defaultSettings(),
      notifications: {
        ...defaultSettings().notifications,
        enabled: true,
        events: { ...defaultSettings().notifications.events, ci_passed: false },
      },
    });
    for (const next of ['success', 'pending', 'failure'] as const) {
      checks = next;
      later(2 * MINUTE);
      await poll();
    }
    expect(notifications.size).toBe(0);
  });

  it('notifies and counts a PR with an old last commit', async () => {
    let checks: CheckState = 'pending';
    const lastCommit = new Date(NOW - 35 * 24 * 60 * MINUTE).toISOString();
    github(() => searchResponse([prNode({ commits: headCommit(CHECKS[checks], {}, lastCommit) })]));
    await setItem('settings', {
      ...defaultSettings(),
      ...(await getItem('settings')),
      notifications: { ...defaultSettings().notifications, enabled: true },
    });
    await signIn();
    await poll();
    checks = 'failure';
    later(2 * MINUTE);
    await poll();
    const { notifications, badge } = fakeChrome().__state;
    expect([...notifications.keys()]).toEqual([`${PR}:ci_failed:${'a'.repeat(40)}:1`]);
    expect(badge.text).toBe('1');
  });

  it('notifies and counts a draft opened by a bot despite legacy preferences', async () => {
    // Keys an older version stored: normalization drops them.
    const legacy = { hideDrafts: true, hideBots: true, badge: 'attention' as const };
    await setItem('settings', { ...defaultSettings(), ...legacy });
    let checks: CheckState = 'pending';
    const dependabot = { __typename: 'Bot', login: 'dependabot', avatarUrl: 'a' };
    github(() =>
      searchResponse([
        prNode({ isDraft: true, author: dependabot, commits: headCommit(CHECKS[checks]) }),
      ]),
    );
    await setItem('settings', {
      ...defaultSettings(),
      ...(await getItem('settings')),
      notifications: { ...defaultSettings().notifications, enabled: true },
    });
    await signIn();
    await poll();
    checks = 'failure';
    later(2 * MINUTE);
    await poll();
    const { notifications, badge } = fakeChrome().__state;
    expect([...notifications.keys()]).toEqual([`${PR}:ci_failed:${'a'.repeat(40)}:1`]);
    expect(badge.text).toBe('1');
  });

  it('says a PR is ready once: not again when a review or a CI re-run resets its merge facts', async () => {
    let checks: CheckState = 'pending';
    let mergeStateStatus = 'BLOCKED';
    let reviews = [reviewNode('hubot')];
    github(() =>
      searchResponse([
        prNode({
          mergeStateStatus,
          reviewDecision: 'APPROVED',
          commits: headCommit(CHECKS[checks]),
          latestReviews: { nodes: reviews },
        }),
      ]),
    );
    await signIn();
    await poll();
    const types = async () => {
      later(2 * MINUTE);
      return (await poll())?.events.map(({ type }) => type).sort();
    };
    checks = 'success';
    mergeStateStatus = 'CLEAN';
    expect(await types()).toEqual(['ready_to_merge', 'your_turn']);
    // Ready before the poll and after its merge read: no news but the review.
    reviews = [...reviews, reviewNode('octobot', 'COMMENTED')];
    expect(await types()).toEqual(['review_new']);
    // The browser restarted, then an optional check re-ran: the stored baseline alone decides.
    vi.resetModules();
    const restarted = await import('./poller');
    checks = 'pending';
    later(2 * MINUTE);
    expect((await restarted.poll())?.events).toEqual([]);
  });

  it('keeps the poll result when notifying fails', async () => {
    let checks: CheckState = 'pending';
    github((query) => searchWith(checks)(query));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(chrome.notifications, 'create').mockRejectedValue(new Error('no display'));
    await signIn();
    await poll();
    checks = 'failure';
    later(2 * MINUTE);
    expect((await poll())?.events).toHaveLength(2);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type FullPullRequestNode,
  mergeStateResponse,
  prNode,
  reviewNode,
  searchNode,
  searchResponse,
} from '../../tests/fixtures/github';
import { jsonResponse } from '../../tests/fixtures/http';
import { defaultSettings, updateSettings } from '../lib/storage/settings';
import { everyNotification } from '../lib/storage/settings.test-support';
import { getItem, setItem } from '../lib/storage/storage';
import { fakeChrome } from '../test/chrome';
import { poll } from './poller';
import { at, github, later, MINUTE, NOW, signIn } from './poller.test-support';

/** Someone else's PR that asks the viewer (`octocat`) for a review, last updated `updatedAt`. */
const asking = (number: number, updatedAt: string) =>
  prNode({
    number,
    author: { __typename: 'User', login: 'hubot', avatarUrl: '' },
    reviewRequests: { nodes: [{ requestedReviewer: { login: 'octocat' } }] },
    updatedAt,
  });
const shown = () => [...fakeChrome().__state.notifications.keys()];

/** Notifications on, "Created by you" searched before "Review requested" (or `kinds`). */
async function twoSections(kinds = ['authored', 'review_requested']) {
  const settings = defaultSettings();
  settings.notifications = everyNotification();
  settings.sections = settings.sections.map((section) => ({
    ...section,
    enabled: kinds.includes(section.kind),
  }));
  await setItem('settings', settings);
  await signIn();
}

describe('poll on pull requests new to the list', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('notifies a new review request once, not on the first poll or a section turned on', async () => {
    const review = [asking(1, '2026-10-05T12:00:00Z')];
    const mentions = [asking(3, at(NOW + 5 * MINUTE))];
    github((query) => {
      if (query?.includes('user-review-requested:@me')) return searchResponse(review);
      if (query?.includes('mentions:@me')) return searchResponse(mentions);
      return searchResponse([]);
    });
    await twoSections();

    await poll();
    expect(shown()).toEqual([]);

    review.push(asking(2, at(NOW + MINUTE)));
    later(2 * MINUTE);
    await poll();
    expect(shown()).toEqual([`${review[1]?.id}:review_requested:${at(NOW + MINUTE)}`]);

    fakeChrome().__state.notifications.clear();
    later(2 * MINUTE);
    await poll();
    expect(shown()).toEqual([]);

    // Turning "Mentioned" on brings in a PR that asked the viewer a minute ago: not news.
    await updateSettings((current) => ({
      ...current,
      sections: current.sections.map((s) => (s.kind === 'mentioned' ? { ...s, enabled: true } : s)),
    }));
    later(2 * MINUTE);
    const result = await poll();
    expect(result?.snapshot.sections.mentioned).toEqual([mentions[0]?.id]);
    expect(shown()).toEqual([]);
  });

  it('notifies a review request even when an earlier section holds a PR updated after it', async () => {
    const own = [prNode({ number: 9 })];
    const review = [asking(1, '2026-10-05T12:00:00Z')];
    github((query) => {
      if (query?.includes('user-review-requested:@me')) return searchResponse(review);
      return searchResponse(own);
    });
    await twoSections();
    await poll();

    review.push(asking(2, at(NOW + MINUTE)));
    // The viewer's own PR (searched first) got a comment after the request arrived.
    own[0] = prNode({ number: 9, updatedAt: at(NOW + 1.5 * MINUTE) });
    later(2 * MINUTE);
    await poll();
    expect(shown()).toEqual([`${review[1]?.id}:review_requested:${at(NOW + MINUTE)}`]);
  });

  it('notifies a review request made during the poll, after its section was searched', async () => {
    const review = [asking(1, '2026-10-05T12:00:00Z')];
    const mentions = [prNode({ number: 9 })];
    const started = NOW + 2 * MINUTE;
    let during = false;
    github((query) => {
      if (!during) return searchResponse(query?.includes('mentions:@me') ? mentions : review);
      if (query?.includes('user-review-requested:@me')) {
        // Searched at the poll's start; two seconds later the viewer is asked for a review.
        const answer = searchResponse(review);
        review.push(asking(2, at(started + 2_000)));
        vi.setSystemTime(started + 2_000);
        return answer;
      }
      // "Mentioned", searched next, reads a PR updated after the request; the poll ends later.
      mentions[0] = prNode({ number: 9, updatedAt: at(started + 2_500) });
      vi.setSystemTime(started + 3_000);
      return searchResponse(mentions);
    });
    await twoSections(['review_requested', 'mentioned']);
    await poll();
    during = true;
    vi.setSystemTime(started);
    await poll();
    during = false;
    expect((await getItem('snapshot'))?.fetchedAt).toBe(at(started));
    later(2 * MINUTE);
    await poll();
    expect(shown()).toEqual([`${review[1]?.id}:review_requested:${at(started + 2_000)}`]);
  });

  it('shows three notifications per poll, then one summary, across its publications', async () => {
    const review = [asking(1, '2026-10-05T12:00:00Z')];
    const mentions = [asking(9, '2026-10-05T12:00:00Z')];
    github((query) => searchResponse(query?.includes('mentions:@me') ? mentions : review));
    await twoSections(['review_requested', 'mentioned']);
    await poll();
    // Each section brings two review requests, in a publication of its own.
    review.push(asking(2, at(NOW + MINUTE)), asking(3, at(NOW + MINUTE)));
    mentions.push(asking(10, at(NOW + MINUTE)), asking(11, at(NOW + MINUTE)));
    later(2 * MINUTE);
    expect((await poll())?.events).toHaveLength(4);
    const separate = shown().filter((id) => !id.startsWith('summary:'));
    expect(separate).toEqual(
      [review[1]?.id, review[2]?.id].map((id) => expect.stringContaining(`${id}:`)),
    );
    expect(shown().filter((id) => id.startsWith('summary:'))).toHaveLength(1);
  });

  it('keeps the complete list as baseline and date after a poll that failed midway', async () => {
    const own = [prNode({ number: 9 })];
    const review = [asking(1, '2026-10-05T12:00:00Z')];
    let reviewsDown = false;
    github((query) => {
      if (!query?.includes('user-review-requested:@me')) return searchResponse(own);
      if (reviewsDown) throw new TypeError('Failed to fetch');
      return searchResponse(review);
    });
    await twoSections();
    await poll();

    review.push(asking(2, at(NOW + MINUTE)));
    own[0] = prNode({ number: 9, updatedAt: at(NOW + 1.5 * MINUTE) });
    reviewsDown = true;
    later(2 * MINUTE);
    expect(await poll()).toBeNull();
    // The first section was published, dated as the last complete poll.
    const partial = await getItem('snapshot');
    expect(partial?.pullRequests[own[0].id]?.updatedAt).toBe(at(NOW + 1.5 * MINUTE));
    expect(partial?.fetchedAt).toBe(at(NOW));

    reviewsDown = false;
    later(10 * MINUTE);
    await poll();
    expect(shown()).toEqual([`${review[1]?.id}:review_requested:${at(NOW + MINUTE)}`]);
    expect((await getItem('snapshot'))?.fetchedAt).toBe(at(NOW + 12 * MINUTE));
  });
});

/** Own PRs ready to merge, approved and clean, last updated a day ago. */
const ready = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    prNode({
      number: i + 1,
      reviewDecision: 'APPROVED',
      mergeable: 'MERGEABLE',
      mergeStateStatus: 'CLEAN',
      updatedAt: '2026-10-05T12:00:00Z',
    }),
  );

/** Serves `own` to "Created by you" as GitHub does: the search carries no merge facts. */
function ownReady(own: FullPullRequestNode[]) {
  const search = own.map(
    ({ reviewDecision: _r, mergeable: _m, mergeStateStatus: _s, ...node }) => node,
  );
  github(
    (query) => searchResponse(query?.includes(' author:@me') ? search : []),
    undefined,
    (ids) => jsonResponse({ data: mergeStateResponse(ids, own) }),
  );
}

describe('poll on merge facts read for the first time', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('says nothing for PRs ready all along whose read a first poll deferred', async () => {
    const own = ready(30);
    ownReady(own);
    await twoSections(['authored']);
    const first = await poll();
    // 20 merge reads per poll: ten PRs wait for the next one.
    expect(first?.snapshot.mergeStateDue).toHaveLength(10);
    later(3 * MINUTE);
    const second = await poll();
    expect(second?.snapshot.mergeStateDue).toBeUndefined();
    expect(second?.events).toEqual([]);
    expect(shown()).toEqual([]);
  });

  it('says nothing for a ready PR a section turned on brings, read in the same poll', async () => {
    const own = ready(1).map((node) => ({ ...node, updatedAt: at(NOW + MINUTE) }));
    ownReady(own);
    await twoSections(['review_requested']);
    await poll();
    await updateSettings((current) => ({
      ...current,
      sections: current.sections.map((s) => (s.kind === 'authored' ? { ...s, enabled: true } : s)),
    }));
    later(2 * MINUTE);
    const result = await poll({ reason: 'user' });
    expect(result?.snapshot.pullRequests[own[0]?.id ?? '']?.mergeStateStatus).toBe('clean');
    expect(result?.events).toEqual([]);
    expect(shown()).toEqual([]);
  });

  it('still says when a PR new to a section searched as before arrives ready', async () => {
    const own = ready(1).map((node) => ({ ...node, updatedAt: at(NOW + MINUTE) }));
    const shownNow: FullPullRequestNode[] = [];
    ownReady(shownNow);
    await twoSections(['authored']);
    await poll();
    shownNow.push(...own);
    ownReady(shownNow);
    later(2 * MINUTE);
    await poll();
    expect(shown()).toEqual([expect.stringContaining(`${own[0]?.id}:your_turn:ready_to_merge:`)]);
  });

  it('still says ready once a PR read before turns ready after a change', async () => {
    const own = ready(1).map((node) => ({ ...node, mergeStateStatus: 'BLOCKED' }));
    ownReady(own);
    await twoSections(['authored']);
    await poll();
    own[0] = {
      ...(own[0] as FullPullRequestNode),
      mergeStateStatus: 'CLEAN',
      updatedAt: at(NOW + MINUTE),
    };
    ownReady(own);
    later(2 * MINUTE);
    await poll();
    expect(shown()).toEqual(
      expect.arrayContaining([expect.stringContaining(`${own[0]?.id}:ready_to_merge:`)]),
    );
  });

  describe('reset by a change that keeps a PR ready', () => {
    /** `own` approved again, by someone else: the change resets their merge facts. */
    const approvedAgain = (own: FullPullRequestNode[]) =>
      own.map((node) => ({
        ...node,
        latestReviews: { nodes: [reviewNode('monalisa', 'APPROVED', at(NOW + MINUTE))] },
        updatedAt: at(NOW + MINUTE),
      }));

    it('says nothing once a poll that failed before their read is followed', async () => {
      let own = ready(1);
      let down = false;
      github(
        (query) => {
          if (query?.includes('user-review-requested:@me') && down)
            throw new TypeError('Failed to fetch');
          return searchResponse(query?.includes(' author:@me') ? own.map(searchNode) : []);
        },
        undefined,
        (ids) => jsonResponse({ data: mergeStateResponse(ids, own) }),
      );
      await twoSections();
      await poll();
      own = approvedAgain(own);
      down = true;
      later(2 * MINUTE);
      expect(await poll()).toBeNull();
      down = false;
      later(2 * MINUTE);
      expect((await poll({ reason: 'user' }))?.events).toEqual([]);
      expect(shown()).toEqual([expect.stringContaining(':approved:')]);
    });

    it('says nothing for those whose read the budget deferred', async () => {
      let own = ready(30);
      ownReady(own);
      await twoSections(['authored']);
      await poll();
      later(3 * MINUTE);
      await poll();
      own = approvedAgain(own);
      ownReady(own);
      later(3 * MINUTE);
      expect((await poll())?.snapshot.mergeStateDue).toHaveLength(10);
      later(3 * MINUTE);
      expect((await poll())?.events).toEqual([]);
    });
  });
});

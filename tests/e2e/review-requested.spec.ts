import type { Worker } from '@playwright/test';
import { closedNode, nodesResponse, prNode, searchResponse } from '../fixtures/github';
import { expect, test } from './fixtures';

const shown = (worker: Worker) =>
  worker.evaluate(async () => Object.keys(await chrome.notifications.getAll()));

/** Someone else's PR asking the viewer for a review, last updated now. */
const asking = (number: number) =>
  prNode({
    number,
    author: { __typename: 'User', login: 'hubot', avatarUrl: '' },
    reviewRequests: { nodes: [{ requestedReviewer: { login: 'octocat' } }] },
    updatedAt: new Date().toISOString(),
  });

test.beforeEach(async ({ seedStorage }) => {
  await seedStorage({ settings: { notifications: { enabled: true } } });
});

test('a review asked on a new pull request notifies once', async ({
  github,
  signIn,
  poll,
  serviceWorker,
}) => {
  const requested: ReturnType<typeof asking>[] = [asking(1)];
  github.onGraphQL('ProwlSearch', (variables) =>
    searchResponse(
      String(variables.query).includes('user-review-requested:@me') ? requested : [],
      variables,
    ),
  );
  await signIn();
  await poll();
  // The first poll has no baseline: what is already there is not news.
  expect(await shown(serviceWorker)).toEqual([]);

  const fresh = asking(2);
  requested.push(fresh);
  await poll();
  const id = `${fresh.id}:review_requested:${fresh.updatedAt}`;
  expect(await shown(serviceWorker)).toEqual([id]);

  await serviceWorker.evaluate((notification) => chrome.notifications.clear(notification), id);
  await poll();
  expect(await shown(serviceWorker)).toEqual([]);
});

test('a review asked before an update to an earlier section still notifies', async ({
  github,
  signIn,
  poll,
  serviceWorker,
}) => {
  const requested: ReturnType<typeof asking>[] = [];
  let own = prNode({ number: 9 });
  github.onGraphQL('ProwlSearch', (variables) => {
    const query = String(variables.query);
    if (query.includes('user-review-requested:@me')) return searchResponse(requested, variables);
    return searchResponse(query.includes(' author:@me') ? [own] : [], variables);
  });
  await signIn();
  await poll();

  const fresh = asking(2);
  requested.push(fresh);
  // The viewer's own PR, searched first, changes after the review was asked.
  own = prNode({ number: 9, updatedAt: new Date(Date.now() + 1000).toISOString() });
  await poll();
  expect(await shown(serviceWorker)).toEqual([`${fresh.id}:review_requested:${fresh.updatedAt}`]);
});

test('a review answered with changes comes back when the author pushes, asked again or not', async ({
  github,
  signIn,
  poll,
  openPanel,
  serviceWorker,
}) => {
  // As GitHub does: answering the request ends it, so its search no longer finds the PR.
  let pr = asking(1);
  let answered = false;
  github.onGraphQL('ProwlSearch', (variables) => {
    const query = String(variables.query);
    const found = query.includes('reviewed-by:@me')
      ? answered
      : query.includes('user-review-requested:@me') && !answered;
    return searchResponse(found ? [pr] : [], variables);
  });
  github.onGraphQL('ProwlNodes', ({ ids }) =>
    nodesResponse(ids, [closedNode(pr.id, { state: 'OPEN' })]),
  );
  await signIn();
  await poll();
  const panel = await openPanel();
  await panel.getByRole('tab', { name: /^Review/ }).click();
  await expect(panel.locator('.pr-card')).toHaveCount(1);

  answered = true;
  const reviewedAt = new Date().toISOString();
  pr = {
    ...pr,
    reviewRequests: { nodes: [] },
    reviewDecision: 'CHANGES_REQUESTED',
    updatedAt: reviewedAt,
    latestReviews: {
      nodes: [
        {
          id: 'R1',
          state: 'CHANGES_REQUESTED',
          submittedAt: reviewedAt,
          commit: { oid: pr.headRefOid },
          author: { __typename: 'User', login: 'octocat' },
        },
      ],
    },
  };
  await poll();
  await expect(panel.locator('.pr-card')).toHaveCount(0);

  // Committed before the review, pushed after it.
  const pushedAt = new Date(Date.now() + 1000).toISOString();
  pr = { ...pr, headRefOid: 'b'.repeat(40), updatedAt: pushedAt };
  await poll();
  await expect(panel.locator('.pr-card')).toHaveCount(1);
  await expect(panel.locator('.pr-card')).toContainText('Changes requested');
  // The author did not ask again: back in the list, but not announced as a request.
  expect(await shown(serviceWorker)).toEqual([]);
});

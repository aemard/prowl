/** The full page never shows a pull request in place of the one being read, or asked for. */
import { defaultSettings } from '../../src/lib/storage/settings';
import { discussionResponse } from '../fixtures/discussion';
import { changedFiles, commitsResponse, viewedResponse } from '../fixtures/files';
import { closedNode, nodesResponse, prNode, searchResponse } from '../fixtures/github';
import { expect, test } from './fixtures';
import { mockDetail } from './helpers/detailData';
import { ago, authored, by, nodesFor } from './helpers/listData';
import { MOCK_ORIGIN } from './mock-github/server';

const SESSION = 'src/checkout/session.ts';
/** Merged long ago: only GitHub's search has it. */
const ended = {
  ...prNode({ number: 2310, title: 'Bump the session library to 4.0', state: 'MERGED' }),
  url: `${MOCK_ORIGIN}/acme/web/pull/2310`,
  author: by('octocat'),
  createdAt: ago(1200),
  updatedAt: ago(1100),
};

test.beforeEach(async ({ github, seedStorage, signIn, poll }) => {
  github.onGraphQL('ProwlSearch', (variables) => {
    const query = String(variables.query);
    return searchResponse(query.includes('involves:@me') ? [ended] : nodesFor(query), variables);
  });
  mockDetail(github);
  github.on('GET', /^\/repos\/.+\/pulls\/\d+\/files$/, () => ({ body: changedFiles() }));
  github.onGraphQL('ProwlViewedFiles', () => viewedResponse([]));
  github.onGraphQL('ProwlCommits', () => commitsResponse());
  github.onGraphQL('ProwlDiscussion', () => discussionResponse());
  await seedStorage({ settings: { ...defaultSettings(), groupByRepo: false } });
  await signIn();
  await poll();
});

test('a pull request that leaves the list stays open, with the review begun on it', async ({
  github,
  openPanel,
  poll,
  expectNoA11yViolations,
}) => {
  const page = await openPanel('?page');
  await page.setViewportSize({ width: 1440, height: 860 });
  const title = page.getByRole('heading', { level: 2 });
  await expect(title).toHaveText(/^Refactor checkout flow/);
  await page.getByRole('tab', { name: 'Changes' }).click();
  await page.getByRole('button', { name: `Comment on ${SESSION}:43` }).click();
  const box = page.getByRole('textbox', { name: `Comment on ${SESSION}:43` });
  await box.fill('Half a com');

  const gone = authored[0] as { id: string };
  github.onGraphQL('ProwlSearch', (variables) =>
    searchResponse(
      nodesFor(String(variables.query)).filter(({ id }) => id !== gone.id),
      variables,
    ),
  );
  github.onGraphQL('ProwlNodes', ({ ids }) => nodesResponse(ids, [closedNode(gone.id)]));
  await poll();
  await expect(page.locator('.list__kept')).toHaveCount(1);
  await expect(title).toHaveText(/^Refactor checkout flow/);
  // Still on the changes, the keyboard still in the box.
  await expect(page.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
  await expect(box).toBeFocused();
  await page.keyboard.type('ment');
  await expect(box).toHaveValue('Half a comment');
  // The poll after has forgotten it.
  await poll();
  await expect(title).toHaveText(/^Refactor checkout flow/);
  await expect(box).toHaveValue('Half a comment');

  await page.getByRole('button', { name: 'Show the list' }).click();
  await expect(page.getByText('Open, not in this list')).toBeVisible();
  await expectNoA11yViolations(page);
  // Closing would lose the text: Chrome asks.
  const asked = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  await (await asked).dismiss();

  // Another one chosen takes its place.
  await page.getByRole('button', { name: /^Details for Add rate limiting/ }).click();
  await expect(title).toHaveText('Add rate limiting middleware');
  await expect(page.locator('.list__kept')).toHaveCount(0);
  await expect(page.locator('.pr-detail')).toHaveCount(1);
});

test('a search result opens on the full page, though no section has it', async ({
  context,
  github,
  openPanel,
}) => {
  const asked: unknown[] = [];
  github.onGraphQL('ProwlPullRequest', ({ id }) => {
    asked.push(id);
    return { node: ended };
  });
  const panel = await openPanel();
  await panel.getByRole('button', { name: 'Search pull requests' }).click();
  await panel.getByRole('searchbox').fill('session library');
  await panel.getByRole('button', { name: /^Details for Bump the session/ }).click();
  const opened = context.waitForEvent('page');
  await panel
    .getByRole('button', { name: /^Open full page/ })
    .last()
    .click();
  const page = await opened;
  await page.setViewportSize({ width: 1440, height: 860 });
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(ended.title);
  await expect(page.getByText('Open, not in this list')).toBeVisible();
  await expect(page.locator('.pr-detail')).toHaveCount(1);
  expect(asked).toEqual([ended.id]);
});

import type { Page } from '@playwright/test';
import { defaultSettings } from '../../src/lib/storage/settings';
import { changedFiles, DIFF_SHA } from '../fixtures/files';
import { searchResponse } from '../fixtures/github';
import { threadNode, threadsResponse } from '../fixtures/threads';
import { expect, saveScreenshot, test } from './fixtures';
import { mockDetail } from './helpers/detailData';
import { nodesFor } from './helpers/listData';

const openCard = (page: Page) =>
  page.locator('.pr-card', { has: page.locator('.pr-card__toggle[aria-expanded="true"]') });

/** One on a changed line, one on code the diff no longer shows. */
const THREADS = [
  threadNode('1', { path: 'src/checkout/session.ts', line: 42 }),
  threadNode('2', { path: 'src/checkout/legacy.ts', line: 8, isOutdated: true }),
];

test.beforeEach(async ({ github, seedStorage, signIn, poll }) => {
  github.onGraphQL('ProwlSearch', (variables) =>
    searchResponse(nodesFor(variables.query), variables),
  );
  mockDetail(github);
  github.on('GET', /^\/repos\/.+\/pulls\/\d+\/files$/, () => ({ body: changedFiles() }));
  github.onGraphQL('ProwlReviewThreads', () => threadsResponse(THREADS));
  const settings = defaultSettings();
  settings.sections = settings.sections.map((section) => ({ ...section, enabled: true }));
  await seedStorage({ settings: { ...settings, groupByRepo: false } });
  await signIn();
  await poll();
});

test('the header opens the full page: sections, list and one pull request side by side', async ({
  context,
  openPanel,
  expectNoA11yViolations,
}) => {
  const panel = await openPanel();
  const opened = context.waitForEvent('page');
  await panel.getByRole('button', { name: 'Open full page' }).click();
  const page = await opened;
  await page.setViewportSize({ width: 1200, height: 760 });
  await expect(page.getByRole('button', { name: 'Open full page' })).toHaveCount(0);

  // The first pull request is shown beside the list, not inside it.
  await expect(openCard(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(/^Refactor checkout flow/);
  const list = await page.locator('.pr-list').first().boundingBox();
  const detail = await page.locator('.pr-detail').boundingBox();
  expect(detail?.x).toBeGreaterThanOrEqual((list?.x ?? 0) + (list?.width ?? 0));
  await expect(page.getByRole('list', { name: 'Reviewers' })).toBeVisible();
  await expectNoA11yViolations(page);
  await saveScreenshot(page, 'full-page');

  // Another card takes its place; Escape and a second click keep it.
  await page.getByRole('button', { name: /^Details for Add rate limiting/ }).click();
  await expect(openCard(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Add rate limiting middleware');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Details for Add rate limiting/ }).click();
  await expect(openCard(page)).toHaveCount(1);

  // The sections stand in a column: down goes to the next one, and its first card is shown.
  await page.getByRole('tab', { name: /^Mine/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('tab', { name: /^Review/ })).toBeFocused();
  await expect(openCard(page)).toHaveCount(1);

  // Too narrow for three columns, it is the panel again.
  await page.setViewportSize({ width: 600, height: 900 });
  await expect(page.locator('.pr-detail')).toHaveCSS('position', 'static');
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);
});

test('the full page shows the diff, with its conversations and comments on their lines', async ({
  github,
  openPanel,
  expectNoA11yViolations,
}) => {
  const sent: unknown[] = [];
  github.on('POST', '/repos/acme/web/pulls/2481/comments', ({ body }) => {
    sent.push(body);
    return { status: 201, body: { id: 1 } };
  });
  const page = await openPanel('?page');
  await page.setViewportSize({ width: 1200, height: 760 });
  const changes = page.getByRole('region', { name: 'Changes' });
  const session = changes.locator('details', { hasText: 'src/checkout/session.ts' }).first();
  await expect(session.locator('[data-kind="add"]')).toHaveCount(3);
  await expect(changes.getByText('No text diff')).toBeVisible();

  // Each conversation is said once: on its line, or in the list when its line is gone.
  await expect(session.locator('.review-thread')).toHaveCount(1);
  await expect(session.locator('.diff__line', { hasText: 'sessions.create({ cart' })).toContainText(
    'Should this be a constant?',
  );
  await expect(page.locator('.review-threads .review-thread')).toHaveCount(1);
  await expectNoA11yViolations(page);
  await changes.scrollIntoViewIfNeeded();
  await changes.evaluate((el) => el.scrollIntoView());
  await saveScreenshot(page, 'full-page-diff');

  // From the keyboard: down to a line, Enter, write, send.
  const first = session.getByRole('button', { name: 'Comment on src/checkout/session.ts:38' });
  await first.focus();
  for (let n = 0; n < 5; n++) await page.keyboard.press('ArrowDown');
  const line = session
    .getByRole('button', { name: 'Comment on src/checkout/session.ts:41' })
    .last();
  await expect(line).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Nice, one session per cart.');
  await session
    .getByRole('button', { name: 'Comment', exact: false })
    .filter({ hasText: /^Comment$/ })
    .click();
  await expect(page.getByText('Commented on acme/web#2481')).toBeVisible();
  expect(sent).toEqual([
    {
      body: 'Nice, one session per cart.',
      commit_id: DIFF_SHA,
      path: 'src/checkout/session.ts',
      side: 'RIGHT',
      line: 41,
    },
  ]);
  await expect(line).toBeFocused();
});

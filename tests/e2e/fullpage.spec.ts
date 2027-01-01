import type { Page } from '@playwright/test';
import { defaultSettings } from '../../src/lib/storage/settings';
import { discussionResponse } from '../fixtures/discussion';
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
  github.onGraphQL('ProwlDiscussion', () => discussionResponse());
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
  await expect(page.getByRole('region', { name: 'Description' })).toContainText('☑ Pay with');
  await expect(page.getByRole('region', { name: 'Discussion' }).getByRole('listitem')).toHaveCount(
    3,
  );
  await expect(page.locator('.review-threads .review-thread')).toHaveCount(2);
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

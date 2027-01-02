import type { Page } from '@playwright/test';
import { defaultSettings } from '../../src/lib/storage/settings';
import { discussionResponse } from '../fixtures/discussion';
import { searchResponse } from '../fixtures/github';
import { reactionGroups } from '../fixtures/reactions';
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
  github,
  openPanel,
  expectNoA11yViolations,
}) => {
  const panel = await openPanel();
  await panel.getByRole('button', { name: /^Details for Add rate limiting/ }).click();
  const opened = context.waitForEvent('page');
  await panel.getByRole('button', { name: 'Open full page', exact: true }).click();
  const page = await opened;
  await page.setViewportSize({ width: 1200, height: 760 });
  await expect(page.getByRole('button', { name: 'Open full page' })).toHaveCount(0);

  // On the same pull request, in the panel's place.
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Add rate limiting middleware');
  await expect.poll(() => panel.isClosed()).toBe(true);
  await page.getByRole('button', { name: /^Details for Refactor checkout/ }).click();

  // It is shown beside the list, not inside it.
  await expect(openCard(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(/^Refactor checkout flow/);
  const list = await page.locator('.pr-list').first().boundingBox();
  const detail = await page.locator('.pr-detail').boundingBox();
  expect(detail?.x).toBeGreaterThanOrEqual((list?.x ?? 0) + (list?.width ?? 0));
  await expect(page.getByRole('region', { name: 'Description' })).toContainText('☑ Pay with');
  await expect(page.getByRole('region', { name: 'Discussion' }).getByRole('listitem')).toHaveCount(
    3,
  );
  await expect(page.locator('.review-threads .review-thread')).toHaveCount(2);
  await expectNoA11yViolations(page);
  await saveScreenshot(page, 'full-page');

  // A reaction to a comment, from the keyboard.
  github.onGraphQL('ProwlReact', () => ({
    addReaction: { reactionGroups: reactionGroups({ THUMBS_UP: [1], EYES: [1, true] }) },
  }));
  const comment = page.locator('.pr-discussion__message').last();
  await comment.getByRole('button', { name: 'Add reaction' }).press('Enter');
  await page.keyboard.press('e');
  await expectNoA11yViolations(page);
  await page.keyboard.press('Enter');
  await expect(comment.getByRole('button', { name: 'Eyes, 1', pressed: true })).toBeVisible();

  // What surrounds it waits behind a button.
  const reviewers = page.getByRole('list', { name: 'Reviewers' });
  await expect(reviewers).toHaveCount(0);
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(reviewers).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole('button', { name: 'Details', exact: true }).click();

  // Another card takes its place; Escape and a second click keep it.
  await page.getByRole('button', { name: /^Details for Add rate limiting/ }).click();
  await expect(openCard(page)).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('Add rate limiting middleware');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Details for Add rate limiting/ }).click();
  await expect(openCard(page)).toHaveCount(1);

  // The sections are above the list; the first card of the next one is shown.
  await page.getByRole('tab', { name: /^Mine/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: /^Review/ })).toBeFocused();
  await expect(openCard(page)).toHaveCount(1);

  // Too narrow for three columns, it is the panel again.
  await page.setViewportSize({ width: 600, height: 900 });
  await expect(page.locator('.pr-detail')).toHaveCSS('position', 'static');
  await expect(page.getByRole('heading', { level: 2 })).toHaveCount(0);
});

test('goes back to the side panel, and the page closes', async ({ openPanel, serviceWorker }) => {
  const page = await openPanel('?page');
  await page.setViewportSize({ width: 1200, height: 760 });
  await expect(openCard(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Back to the side panel' }).click();
  await expect.poll(() => page.isClosed()).toBe(true);
  const panels = () =>
    serviceWorker.evaluate(
      async () => (await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] })).length,
    );
  await expect.poll(panels).toBe(1);
});

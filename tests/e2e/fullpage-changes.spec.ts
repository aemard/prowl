/** The full page's Changes view: reading the diff, and reviewing it from there. */
import type { Page } from '@playwright/test';
import { defaultSettings } from '../../src/lib/storage/settings';
import { checksResponse } from '../fixtures/checks';
import { discussionResponse } from '../fixtures/discussion';
import { changedFiles, commitsResponse, DIFF_SHA, viewedResponse } from '../fixtures/files';
import { searchResponse } from '../fixtures/github';
import { threadNode, threadsResponse } from '../fixtures/threads';
import { expect, saveScreenshot, test } from './fixtures';
import { mockDetail } from './helpers/detailData';
import { nodesFor } from './helpers/listData';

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
  github.onGraphQL('ProwlViewedFiles', () => viewedResponse(['docs/checkout.png']));
  github.onGraphQL('ProwlCommits', () => commitsResponse());
  github.onGraphQL('ProwlDiscussion', () => discussionResponse());
  github.onGraphQL('ProwlChecks', () => checksResponse());
  github.onGraphQL('ProwlReviewThreads', () => threadsResponse(THREADS));
  await seedStorage({ settings: { ...defaultSettings(), groupByRepo: false } });
  await signIn();
  await poll();
});

const SESSION = 'src/checkout/session.ts';
const fileOf = (page: Page, path: string) =>
  page.locator('.diff', { has: page.locator('.diff__path', { hasText: path }) });
const lineOf = (page: Page, line: number) =>
  fileOf(page, SESSION).getByRole('button', { name: `Comment on ${SESSION}:${line}`, exact: true });

async function openChanges(page: Page, size = { width: 1440, height: 860 }) {
  await page.setViewportSize(size);
  await page.getByRole('tab', { name: 'Overview' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Changes' })).toBeFocused();
  await expect(fileOf(page, SESSION).locator('[data-kind="add"]')).toHaveCount(3);
}

test('the changes take the room of the list, with conversations on their lines', async ({
  github,
  openPanel,
  expectNoA11yViolations,
}) => {
  const marked: unknown[] = [];
  github.onGraphQL('ProwlMarkViewed', ({ path }) => {
    marked.push(path);
    return { markFileAsViewed: { pullRequest: { id: 'x' } } };
  });
  const page = await openPanel('?page');
  await openChanges(page);
  await expect(page.locator('.pr-card__summary').first()).toBeHidden();
  // The list is a button away.
  await page.getByRole('button', { name: 'Show the list' }).click();
  await expect(page.locator('.pr-card__summary').first()).toBeVisible();
  await page.getByRole('button', { name: 'Hide the list' }).click();
  await expect(page.locator('.pr-card__summary').first()).toBeHidden();
  await expect(page.locator('.review-thread')).toHaveCount(1);
  await expect(
    fileOf(page, SESSION).locator('.diff__line', { hasText: 'sessions.create({ cart' }),
  ).toContainText('Should this be a constant?');
  await expectNoA11yViolations(page);
  // The pictures of the README, without the focus ring of the keyboard above.
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.getByRole('heading', { level: 2 }).click();
  await saveScreenshot(page, 'full-page-changes');

  // Viewed folds the file, here and on GitHub; the index goes back to it.
  await expect(page.getByText('1 of 3 viewed')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Viewed on src/checkout/reducers.ts' }).click();
  await expect(page.getByText('2 of 3 viewed')).toBeVisible();
  const reducers = fileOf(page, 'src/checkout/reducers.ts');
  await expect(reducers.locator('.diff__line')).toHaveCount(0);
  expect(marked).toEqual(['src/checkout/reducers.ts']);
  await page.getByRole('navigation', { name: 'Files' }).getByText('reducers.ts').click();
  await expect(reducers.locator('.diff__line').first()).toBeVisible();

  // The list is back with the overview.
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.locator('.pr-card__summary').first()).toBeVisible();
});

test('comments on lines: one sent at once, the others together as a review', async ({
  github,
  openPanel,
  expectNoA11yViolations,
}) => {
  const sent: unknown[] = [];
  github.on('POST', '/repos/acme/web/pulls/2481/comments', ({ body }) => {
    sent.push(body);
    return { status: 201, body: { id: 1 } };
  });
  github.onGraphQL('ProwlSendComments', (variables) => {
    sent.push(variables);
    return { addPullRequestReview: { pullRequestReview: { id: 'r' } } };
  });
  const page = await openPanel('?page');
  await openChanges(page, { width: 1200, height: 760 });
  const session = fileOf(page, SESSION);

  // From the keyboard: down to a line, Enter, write, send.
  await lineOf(page, 38).focus();
  for (let n = 0; n < 5; n++) await page.keyboard.press('ArrowDown');
  const added = lineOf(page, 41).last();
  await expect(added).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Nice, one session per cart.');
  await session.locator('.review-thread__send button').first().click();
  await expect(page.getByText('Commented on acme/web#2481')).toBeVisible();
  await expect(added).toBeFocused();
  const place = { path: SESSION, side: 'RIGHT' };
  expect(sent.splice(0)).toEqual([
    { ...place, line: 41, commit_id: DIFF_SHA, body: 'Nice, one session per cart.' },
  ]);

  // Several lines, kept for the review.
  await added.click();
  await lineOf(page, 43).click({ modifiers: ['Shift'] });
  await page
    .getByRole('textbox', { name: `Comment on ${SESSION}:41-43` })
    .fill('Abort on unmount?');
  await page.getByRole('button', { name: 'Add to review' }).click();
  await expect(session.getByText('Not sent yet')).toBeVisible();
  await expectNoA11yViolations(page);
  expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'Send 1 comment' }).click();
  await expect(session.getByText('Not sent yet')).toHaveCount(0);
  expect(sent).toEqual([
    expect.objectContaining({
      event: 'COMMENT',
      oid: DIFF_SHA,
      threads: [
        { ...place, line: 43, startLine: 41, startSide: 'RIGHT', body: 'Abort on unmount?' },
      ],
    }),
  ]);
});

test('the files answer to keys, and show the lines the diff leaves out', async ({
  github,
  openPanel,
  expectNoA11yViolations,
}) => {
  const source = Array.from({ length: 60 }, (_, index) => `// line ${index + 1}`).join('\n');
  const asked: string[] = [];
  github.on('GET', /^\/repos\/.+\/contents\/.+$/, ({ path }) => {
    asked.push(path);
    return { body: { encoding: 'base64', content: Buffer.from(source).toString('base64') } };
  });
  github.onGraphQL('ProwlMarkViewed', () => ({ markFileAsViewed: { pullRequest: { id: 'x' } } }));
  const page = await openPanel('?page');
  await openChanges(page, { width: 1200, height: 760 });
  const index = page.getByRole('navigation', { name: 'Files' });
  const current = index.locator('[aria-current]');
  await expect(current).toContainText('session.ts');

  await page.keyboard.press('j');
  await expect(fileOf(page, 'src/checkout/reducers.ts').locator('summary')).toBeFocused();
  await expect(current).toContainText('reducers.ts');
  await page.keyboard.press('x');
  await expect(page.getByText('2 of 3 viewed')).toBeVisible();
  await page.keyboard.press('j');
  await expect(current).toContainText('checkout.png');
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await expect(current).toContainText('session.ts');

  const session = fileOf(page, SESSION);
  await session.getByRole('button', { name: 'Show more lines' }).first().click();
  await expect(session.locator('.diff__line').first()).toContainText('// line 8');
  await session.getByRole('button', { name: 'Show more lines' }).first().click();
  await expect(session.locator('.diff__line').first()).toContainText('// line 1');
  await expectNoA11yViolations(page);
  expect(asked).toHaveLength(1);
});

test('the actions show what failed, by workflow', async ({ openPanel, expectNoA11yViolations }) => {
  const page = await openPanel('?page');
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.getByRole('tab', { name: 'Actions' }).click();
  const build = page.locator('.run', { hasText: 'build' });
  await expect(build.getByText("Cannot find name 'useEffect'")).toBeVisible();
  await expect(build.getByRole('listitem').filter({ hasText: 'Install' })).toContainText('21s');
  await expect(page.getByText('Deployed to staging')).toBeHidden();
  await expect(page.getByRole('button', { name: /^Re-run failed/ })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole('heading', { level: 2 }).click();
  await saveScreenshot(page, 'full-page-actions');

  // From the error to its line.
  await build.getByRole('button', { name: `${SESSION}:41` }).click();
  await expect(page.getByRole('tab', { name: 'Changes' })).toHaveAttribute('aria-selected', 'true');
  await expect(lineOf(page, 41).last()).toBeFocused();
});

test('side by side, one commit alone, and the conversations by key', async ({
  github,
  openPanel,
  expectNoA11yViolations,
}) => {
  const asked: string[] = [];
  github.on('GET', /^\/repos\/acme\/web\/(commits|compare)\/.+$/, ({ path }) => {
    asked.push(path);
    return { body: { files: changedFiles().slice(1, 2) } };
  });
  const page = await openPanel('?page');
  await openChanges(page);
  const session = fileOf(page, SESSION);

  await page.getByRole('button', { name: 'Display' }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Side by side' }).click();
  const box = (kind: string) => session.locator(`[data-kind="${kind}"]`).first().boundingBox();
  const [before, after] = [await box('del'), await box('add')];
  expect(before?.y).toBe(after?.y);
  expect((before?.x ?? 0) + (before?.width ?? 0)).toBeLessThanOrEqual((after?.x ?? 0) + 1);
  await expectNoA11yViolations(page);

  await page.keyboard.press('n');
  await expect(page.getByRole('button', { name: /^Reply on/ })).toBeFocused();
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.getByRole('heading', { level: 2 }).click();
  await saveScreenshot(page, 'full-page-split');

  const picker = page.getByRole('combobox', { name: 'Changes to show' });
  await picker.selectOption('Since your last review');
  await expect(page.locator('.diff')).toHaveCount(1);
  await expect(page.getByText('To comment, show all changes.')).toBeVisible();
  await expect(page.locator('button.diff__number')).toHaveCount(0);
  await picker.selectOption('Remove the cart reducers');
  await expect(page.locator('.diff')).toHaveCount(1);
  const [a, b] = ['a'.repeat(40), 'b'.repeat(40)];
  expect(asked).toEqual([
    `/repos/acme/web/compare/${a}...${DIFF_SHA}`,
    `/repos/acme/web/commits/${b}`,
  ]);

  // Side by side stays for the next time.
  await page.reload();
  await openChanges(page);
  await expect(session.locator('[data-split="true"]')).toBeVisible();
});

import type { Worker } from '@playwright/test';
import type { Settings } from '../../src/lib/model';
import { headCommit, prNode, searchResponse } from '../fixtures/github';
import { expect, test } from './fixtures';
import { ago, nodesFor } from './helpers/listData';

const BUG = prNode({
  number: 7,
  title: 'Fix flaky login test',
  repository: 'acme/web',
  updatedAt: ago(1),
});

/** The scripts the panel sent to GitHub as search queries, oldest first. */
const searches = (github: Parameters<Parameters<typeof test>[2]>[0]['github']) =>
  github
    .requestsFor('ProwlSearch')
    .map((request) => String((request.body as { variables: { query: string } }).variables.query));

const savedSettings = (worker: Worker) =>
  worker.evaluate(
    async () => (await chrome.storage.local.get('settings')).settings as Settings | undefined,
  );
const pollPeriod = (worker: Worker) =>
  worker.evaluate(async () => (await chrome.alarms.get('poll'))?.periodInMinutes);
const notificationIds = (worker: Worker) =>
  worker.evaluate(async () => Object.keys(await chrome.notifications.getAll()));

test.beforeEach(async ({ context, github, signIn, poll }) => {
  github.onGraphQL('ProwlSearch', (variables) =>
    searchResponse(
      String(variables.query).includes('label:bug') ? [BUG] : nodesFor(variables.query),
      variables,
    ),
  );
  await signIn();
  await poll();
  // `poll()` leaves the page it sent from open, and it would mark cards seen like a panel.
  for (const page of context.pages()) if (page.url().includes('/sidepanel/')) await page.close();
});

test('the home names every page and what it is set to; a page opens and closes from the keyboard', async ({
  openPanel,
}) => {
  const panel = await openPanel('#/settings');
  const rows = panel.getByRole('navigation', { name: 'Settings' }).getByRole('link');
  await expect(rows).toHaveText([
    /^octocat/,
    /^Sections/,
    /^Repositories/,
    /^Notifications and badge/,
    /^Display/,
    /^Keyboard shortcuts/,
    /^Refresh/,
    /^On-device AI in Chrome/,
    /^Privacy and permissions/,
  ]);
  // One screen, even in a short panel: nothing to scroll for.
  await panel.setViewportSize({ width: 360, height: 700 });
  expect(await panel.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
    true,
  );

  const refresh = rows.filter({ hasText: 'Refresh' });
  await expect(refresh).toContainText('Every 2 min');
  await refresh.focus();
  await panel.keyboard.press('Enter');
  await expect(panel.getByRole('heading', { level: 2, name: 'Refresh' })).toBeFocused();
  await panel.getByLabel('Refresh every (minutes)').fill('5');
  await panel.getByRole('link', { name: 'Back to settings' }).click();
  await expect(refresh).toBeFocused();
  await expect(refresh).toContainText('Every 5 min');

  // Chrome's own Back works too, and neither way back leaves the page just closed behind it.
  const home = panel.getByRole('heading', { level: 2, name: 'Settings' });
  await refresh.click();
  await panel.goBack();
  await expect(home).toBeVisible();
  await refresh.click();
  await expect(panel.getByRole('heading', { level: 2, name: 'Refresh' })).toBeFocused();
  await panel.keyboard.press('Escape');
  await expect(refresh).toBeFocused();
  expect(await panel.evaluate(() => window.navigation.currentEntry?.index)).toBe(
    await panel.evaluate(() => window.navigation.entries().length - 2),
  );
});

test.describe('scope', () => {
  test('turning a section on fetches it without waiting for the next poll', async ({
    openPanel,
    github,
  }) => {
    const panel = await openPanel('#/settings/sections');
    const section = panel.getByRole('switch', { name: 'Review requested' });
    await expect(section).toHaveAttribute('aria-checked', 'false');
    await section.click();
    await expect(section).toHaveAttribute('aria-checked', 'true');

    await expect
      .poll(() => searches(github).some((query) => query.includes('review-requested:@me')))
      .toBe(true);
    await panel.getByRole('link', { name: 'Back to pull requests' }).click();
    await expect(panel.getByRole('tab', { name: /^Review/ })).toHaveText('Review3');
  });

  test('adds, edits and removes a custom section, checking its query first', async ({
    openPanel,
    github,
  }) => {
    const panel = await openPanel('#/settings/sections');
    await panel.getByRole('button', { name: 'Add custom section' }).click();
    const dialog = panel.getByRole('dialog', { name: 'Add custom section' });
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog.getByText('Give the section a name.')).toBeVisible();
    await expect(dialog.getByLabel('Name')).toBeFocused();

    await dialog.getByLabel('Name').fill('Bugs');
    await dialog.getByLabel('Search query').fill('is:issue label:bug');
    await expect(dialog.getByText(/follows pull requests only/)).toBeVisible();
    await dialog.getByLabel('Search query').fill('label:bug');
    await expect(dialog.getByText(/follows pull requests only/)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);

    await expect(panel.getByRole('switch', { name: 'Bugs' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect
      .poll(() => searches(github).some((query) => query.includes('label:bug')))
      .toBe(true);
    await panel.getByRole('link', { name: 'Back to pull requests' }).click();
    await expect(panel.getByRole('tab', { name: /Bugs/ })).toHaveText('Bugs1');
    await panel.getByRole('tab', { name: /Bugs/ }).click();
    await expect(panel.locator('.pr-card')).toContainText('Fix flaky login test');

    await panel.getByRole('link', { name: 'Settings' }).click();
    await panel.getByRole('link', { name: /^Sections/ }).click();
    await panel.getByRole('button', { name: 'Edit Bugs' }).click();
    await panel.getByLabel('Name').fill('Flaky tests');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(panel.getByRole('switch', { name: 'Flaky tests' })).toBeVisible();

    await panel.getByRole('button', { name: 'Remove Flaky tests' }).click();
    await expect(panel.getByRole('switch', { name: 'Flaky tests' })).toHaveCount(0);
    await panel.getByRole('button', { name: 'Undo' }).click();
    await expect(panel.getByRole('switch', { name: 'Flaky tests' })).toBeVisible();
  });

  test('include and exclude lists take owners and repositories, and nothing else', async ({
    openPanel,
    serviceWorker,
    github,
  }) => {
    const panel = await openPanel('#/settings/repositories');
    const include = panel.getByRole('group', { name: 'Include' });
    const field = include.getByLabel('Include repository');
    await field.fill('acme/web/extra');
    await include.getByRole('button', { name: 'Add to include list' }).click();
    await expect(include.getByText(/Enter an owner or owner\/name/)).toBeVisible();

    await field.fill('acme');
    await field.press('Enter');
    await field.fill('octo/docs');
    await field.press('Enter');
    await expect(include.getByRole('listitem')).toHaveText(['acme', 'octo/docs']);
    await panel
      .getByRole('group', { name: 'Exclude' })
      .getByLabel('Exclude repository')
      .fill('acme/legacy');
    await panel.getByRole('button', { name: 'Add to exclude list' }).click();

    await expect
      .poll(async () => (await savedSettings(serviceWorker))?.repoInclude)
      .toEqual(['acme', 'octo/docs']);
    await expect
      .poll(async () => (await savedSettings(serviceWorker))?.repoExclude)
      .toEqual(['acme/legacy']);
    await expect
      .poll(() =>
        searches(github).some(
          (query) =>
            query.includes('user:acme') &&
            query.includes('repo:octo/docs') &&
            query.includes('-repo:acme/legacy'),
        ),
      )
      .toBe(true);

    await include.getByRole('button', { name: 'Remove acme', exact: true }).click();
    await expect(include.getByRole('listitem')).toHaveText(['octo/docs']);
    await expect(field).toBeFocused();
  });
});

test.describe('refresh', () => {
  test('the service worker reschedules polling when the interval changes', async ({
    openPanel,
    serviceWorker,
  }) => {
    expect(await pollPeriod(serviceWorker)).toBe(2);
    const panel = await openPanel('#/settings/refresh');
    const interval = panel.getByLabel('Refresh every (minutes)');
    await expect(interval).toHaveValue('2');
    await expect(interval).toBeVisible();
    await expect(panel.getByText('Refresh options', { exact: true })).toHaveCount(0);
    await expect(
      panel.getByText(
        "More pull requests and shorter intervals use more of GitHub's hourly limit.",
      ),
    ).toBeVisible();

    await interval.fill('7');
    await expect.poll(() => pollPeriod(serviceWorker)).toBe(7);
    expect((await savedSettings(serviceWorker))?.pollIntervalMinutes).toBe(7);

    // Less than two minutes is refused, and the schedule stays.
    await interval.fill('1');
    await expect(panel.getByText('Enter a whole number from 2 to 60.')).toBeVisible();
    await interval.blur();
    await expect(interval).toHaveValue('7');
    expect(await pollPeriod(serviceWorker)).toBe(7);
  });

  test('saves how many pull requests each section fetches', async ({
    openPanel,
    serviceWorker,
    github,
  }) => {
    const panel = await openPanel('#/settings/refresh');
    await panel.getByLabel('Pull requests per section').fill('20');
    await expect.poll(async () => (await savedSettings(serviceWorker))?.maxPerSection).toBe(20);
    await expect
      .poll(() =>
        github
          .requestsFor('ProwlSearch')
          .some(
            (request) => (request.body as { variables: { first: number } }).variables.first === 20,
          ),
      )
      .toBe(true);
  });
});

test.describe('notifications', () => {
  test('a test notification appears with the Prowl icon', async ({ openPanel, serviceWorker }) => {
    const panel = await openPanel('#/settings/notifications');
    await panel.getByRole('switch', { name: 'Desktop notifications' }).click();
    await panel.getByRole('button', { name: 'Send test notification' }).click();
    await expect(panel.getByText('Test notification sent.')).toBeVisible();
    await expect.poll(async () => (await notificationIds(serviceWorker)).length).toBe(1);
    expect((await notificationIds(serviceWorker))[0]).toMatch(/^test:\d+$/);
  });

  test('the switches decide which events notify', async ({ openPanel, serviceWorker, github }) => {
    let checks: Record<string, number> = { SUCCESS: 1, IN_PROGRESS: 1 };
    github.onGraphQL('ProwlSearch', (variables) =>
      searchResponse([prNode({ number: 1, commits: headCommit(checks) })], variables),
    );
    const panel = await openPanel('#/settings/notifications');
    await panel.getByRole('switch', { name: 'Desktop notifications' }).click();
    const poll = () =>
      panel.evaluate(() => chrome.runtime.sendMessage({ type: 'poll', reason: 'user' }));
    await poll();

    const ciFails = panel.getByRole('switch', { name: 'CI fails' });
    await ciFails.click();
    await expect(ciFails).toHaveAttribute('aria-checked', 'false');
    await expect
      .poll(async () => (await savedSettings(serviceWorker))?.notifications.events.ci_failed)
      .toBe(false);
    checks = { SUCCESS: 1, FAILURE: 1 };
    await poll();
    expect(await notificationIds(serviceWorker)).toEqual([]);

    // The master switch collapses the detail without resetting event choices.
    const master = panel.getByRole('switch', { name: 'Desktop notifications' });
    await master.click();
    await expect(panel.getByRole('switch', { name: 'CI passes' })).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Send test notification' })).toHaveCount(0);
    await master.click();
    await expect(ciFails).toHaveAttribute('aria-checked', 'false');
    // Events that ask nothing of the user are off by default, under the collapsed "More events".
    const ciPasses = panel.getByRole('switch', { name: 'CI passes' });
    await expect(ciPasses).toBeHidden();
    await panel.getByText('More events').click();
    await expect(ciPasses).toBeVisible();
    await expect(ciPasses).toHaveAttribute('aria-checked', 'false');
  });

  test('quiet hours can cross midnight', async ({ openPanel, serviceWorker }) => {
    const panel = await openPanel('#/settings/notifications');
    await panel.getByRole('switch', { name: 'Desktop notifications' }).click();
    const from = panel.getByLabel('From');
    await expect(from).toHaveCount(0);
    await panel.getByRole('switch', { name: 'Quiet hours' }).click();
    await expect(from).toBeVisible();
    await expect(panel.getByText(/crosses midnight/)).toBeVisible();

    await from.fill('23:30');
    await panel.getByLabel('Until').fill('06:15');
    await expect(panel.getByText(/crosses midnight/)).toBeVisible();
    await expect
      .poll(async () => (await savedSettings(serviceWorker))?.notifications.quietHours)
      .toEqual({ enabled: true, start: '23:30', end: '06:15' });
  });
});

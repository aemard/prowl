import type { Page } from '@playwright/test';
import type { Settings } from '../../src/lib/model';
import { defaultSettings } from '../../src/lib/storage/settings';
import { prNode, searchResponse } from '../fixtures/github';
import { expect, saveScreenshot, test } from './fixtures';
import { nodesFor } from './helpers/listData';
import { MOCK_ORIGIN } from './mock-github/server';

const BUG = prNode({ number: 7, title: 'Fix flaky login test', repository: 'acme/web' });

/** The settings screen, on the page called `title`. */
const group = (panel: Page, title: string) =>
  panel.locator('.settings', { has: panel.getByRole('heading', { level: 2, name: title }) });

/** `SETTINGS_PAGES` of the router, which cannot load outside a page (it reads `location`). */
const SETTINGS_PAGES = [
  'sections',
  'repositories',
  'notifications',
  'display',
  'refresh',
  'shortcuts',
  'ai',
  'account',
  'privacy',
];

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

test.describe('appearance', () => {
  test('theme applies at once, and survives a reload', async ({ openPanel }) => {
    const panel = await openPanel('#/settings/display');
    await panel.getByLabel('Theme').selectOption('dark');
    await expect(panel.locator('html')).toHaveAttribute('data-theme', 'dark');
    await panel.reload();
    await expect(panel.getByLabel('Theme')).toHaveValue('dark');
    await expect(panel.locator('html')).toHaveAttribute('data-theme', 'dark');
    await panel.getByLabel('Theme').selectOption('system');
    await expect(panel.locator('html')).not.toHaveAttribute('data-theme');
  });

  test('sort order applies to the list', async ({ openPanel }) => {
    const panel = await openPanel('#/settings/display');
    await panel.getByLabel('Sort pull requests by').selectOption('repo');
    await panel.getByRole('button', { name: 'Back to pull requests' }).click();
    const repos = await panel.locator('.pr-card').first().textContent();
    expect(repos).toContain('acme/api');
  });

  test('the toolbar badge follows the mode', async ({ openPanel, serviceWorker }) => {
    const badge = () => serviceWorker.evaluate(() => chrome.action.getBadgeText({}));
    await expect.poll(badge).not.toBe('');
    const panel = await openPanel('#/settings/notifications');
    await panel.getByLabel('Toolbar badge').selectOption('off');
    await expect.poll(badge).toBe('');
    await expect(panel.getByText('The toolbar icon shows no number.')).toBeVisible();
    await panel.getByLabel('Toolbar badge').selectOption('attention');
    await expect.poll(badge).not.toBe('');
  });
});

test.describe('account and about', () => {
  test('shows the account and signs out after a confirmation', async ({
    openPanel,
    serviceWorker,
    signIn,
  }) => {
    await signIn({ scopes: ['repo', 'read:org'] });
    const panel = await openPanel('#/settings/account');
    const account = group(panel, 'Account');
    await expect(account).toContainText('octocat');
    await expect(account).toContainText('Classic personal access token');
    await expect(account.getByText('read:org')).toBeVisible();
    // No secret on screen: only the kind of token.
    await expect(panel.locator('body')).not.toContainText('ghp_e2e');

    await account.getByRole('button', { name: 'Sign out' }).click();
    await panel
      .getByRole('dialog', { name: 'Sign out?' })
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect(account).toBeVisible();

    await account.getByRole('button', { name: 'Sign out' }).click();
    await panel.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
    await expect(panel.getByRole('heading', { name: 'See your pull requests here' })).toBeVisible();
    await expect
      .poll(() =>
        serviceWorker.evaluate(async () => Object.keys(await chrome.storage.local.get(null))),
      )
      .not.toContain('auth');
  });

  test('shows the version and opens the project pages on GitHub', async ({
    context,
    openPanel,
    serviceWorker,
  }) => {
    const panel = await openPanel('#/settings');
    const version = await serviceWorker.evaluate(() => chrome.runtime.getManifest().version);
    const about = panel.getByRole('main').locator('footer');
    await expect(about).toContainText(`Version ${version}`);
    // Chrome knows the open-panel command. Whether it binds the suggested key depends on how the
    // extension was installed (an unpacked test load gets none), so About says either way.
    const commands = await serviceWorker.evaluate(() => chrome.commands.getAll());
    expect(commands.map(({ name, description }) => ({ name, description }))).toContainEqual({
      name: 'open-panel',
      description: 'Open Prowl',
    });
    const shortcuts = await openPanel('#/settings/shortcuts');
    await expect(group(shortcuts, 'Keyboard shortcuts')).toContainText(
      'Change it at chrome://extensions/shortcuts',
    );
    await shortcuts.close();

    for (const [name, path] of [
      ['Documentation', '/aemard/prowl#readme'],
      ['Privacy', '/aemard/prowl/blob/main/docs/privacy.md'],
      ['Source code', '/aemard/prowl'],
    ] as const) {
      const opened = context.waitForEvent('page');
      await about.getByRole('link', { name }).click();
      const page = await opened;
      expect(page.url()).toBe(`${MOCK_ORIGIN}${path}`);
      await page.close();
    }
  });
});

test.describe('privacy and permissions', () => {
  test('promises no access to the pages and lists what Chrome granted', async ({
    context,
    openPanel,
    serviceWorker,
    expectNoA11yViolations,
  }) => {
    const panel = await openPanel('#/settings/privacy');
    const privacy = group(panel, 'Privacy and permissions');
    await expect(privacy).toContainText(
      'Prowl cannot see or change the pages you visit: it has no access to your tabs or their content.',
    );

    await expectNoA11yViolations(panel);

    // The rows are what Chrome reports for the loaded extension, not a copy of the docs.
    const granted = await serviceWorker.evaluate(() => chrome.permissions.getAll());
    const rows = privacy.getByRole('list', { name: 'What Prowl may do' }).getByRole('listitem');
    await expect(rows).toHaveCount(
      (granted.permissions?.length ?? 0) + (granted.origins?.length ?? 0),
    );
    await expect(rows.locator('.settings-permissions__name')).toHaveText([
      'Side panel',
      'Storage',
      'Alarms',
      'Notifications',
      new URL(MOCK_ORIGIN).host,
    ]);
    await expect(rows.last()).toContainText('Read your pull requests and act on them');

    for (const colorScheme of ['light', 'dark'] as const) {
      await panel.emulateMedia({ colorScheme });
      await expectNoA11yViolations(panel);
    }

    const opened = context.waitForEvent('page');
    await privacy.getByRole('link', { name: 'Read the privacy policy' }).click();
    const page = await opened;
    expect(page.url()).toBe(`${MOCK_ORIGIN}/aemard/prowl/blob/main/docs/privacy.md`);
    await page.close();
  });

  test('syncs settings through Chrome sync, and never pulls its own copy back', async ({
    openPanel,
    serviceWorker,
  }) => {
    const panel = await openPanel('#/settings/privacy');
    await panel.getByRole('switch', { name: 'Sync settings with your Chrome profile' }).click();
    await panel.getByRole('button', { name: 'Back to settings' }).click();
    await panel.getByRole('link', { name: /^Display/ }).click();
    const sort = panel.getByLabel('Sort pull requests by');
    await sort.selectOption('repo');
    const shared = () =>
      serviceWorker.evaluate(async () => {
        const { settings } = await chrome.storage.sync.get<{ settings: Record<string, unknown> }>(
          'settings',
        );
        const { sync } = await chrome.storage.local.get<{ sync: { deviceId?: string } }>('sync');
        return { sort: settings?.sort, own: settings?.writer === sync?.deviceId };
      });
    await expect.poll(shared).toEqual({ sort: 'repo', own: true });

    // Another device's change is adopted.
    const write = (sort: string, writer?: string) =>
      serviceWorker.evaluate(
        async ([sort, writer]) => {
          const { settings } = await chrome.storage.sync.get<{ settings: object }>('settings');
          const { sync } = await chrome.storage.local.get<{ sync: { deviceId?: string } }>('sync');
          await chrome.storage.sync.set({
            settings: { ...settings, sort, writer: writer ?? sync.deviceId },
          });
        },
        [sort, writer] as const,
      );
    await write('created', 'another-device');
    await expect(sort).toHaveValue('created');
    await expect.poll(shared).toEqual({ sort: 'created', own: false });
    // A stale copy this device wrote itself is not: what is stored here stays.
    await write('updated');
    await panel.waitForTimeout(300);
    await expect(sort).toHaveValue('created');
  });
});

test.describe('look', () => {
  /** A fully used screen: custom section, filters, quiet hours, a token with scopes. */
  const busy: Partial<Settings> = {
    ...defaultSettings(),
    sections: [
      ...defaultSettings().sections.map((section) => ({
        ...section,
        enabled: section.id !== 'assigned',
      })),
      { id: 'custom-1', kind: 'custom', label: 'Bugs', enabled: true, query: 'label:bug' },
    ],
    repoInclude: ['acme', 'octo/docs'],
    repoExclude: ['northwind-engineering/internal-platform-services-monorepo'],
    notifications: {
      ...defaultSettings().notifications,
      events: { ...defaultSettings().notifications.events, ci_passed: false },
      quietHours: { enabled: true, start: '22:00', end: '08:00' },
    },
  };

  test('is accessible in light and dark, and fits the panel', async ({
    openPanel,
    seedStorage,
    signIn,
    expectNoA11yViolations,
  }) => {
    await seedStorage({ settings: busy });
    await signIn({ scopes: ['repo', 'read:org'] });
    const panel = await openPanel('#/settings/sections');
    await expect(panel.getByRole('switch', { name: 'Bugs' })).toBeVisible();

    for (const colorScheme of ['light', 'dark'] as const) {
      await panel.emulateMedia({ colorScheme });
      await expectNoA11yViolations(panel);
    }

    // The dialog, too, and the field errors it shows.
    await panel.getByRole('button', { name: 'Add custom section' }).click();
    await panel.getByRole('button', { name: 'Save' }).click();
    await expectNoA11yViolations(panel);
    await panel.screenshot({ path: test.info().outputPath('dialog.png') });
    await panel.keyboard.press('Escape');

    const overflow = await panel.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('every page is accessible and fits the panel, down to 320 px', async ({
    openPanel,
    seedStorage,
    signIn,
    expectNoA11yViolations,
  }) => {
    await seedStorage({ settings: busy });
    await signIn({ scopes: ['repo', 'read:org'] });
    const panel = await openPanel('#/settings');
    await panel.setViewportSize({ width: 320, height: 760 });
    for (const page of SETTINGS_PAGES) {
      await panel.evaluate((hash) => {
        location.hash = hash;
      }, `#/settings/${page}`);
      await expect(panel.getByRole('button', { name: 'Back to settings' })).toBeVisible();
      await expectNoA11yViolations(panel);
      expect(
        await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        page,
      ).toBe(true);
    }
  });

  test('screenshots', async ({ openPanel, seedStorage, signIn }) => {
    await seedStorage({ settings: busy });
    await signIn({ scopes: ['repo', 'read:org'] });
    const panel = await openPanel('#/settings');
    await panel.emulateMedia({ colorScheme: 'light' });
    await expect(panel.getByRole('link', { name: /^Sections/ })).toContainText('Bugs');
    await saveScreenshot(panel, 'settings');
    await panel.getByRole('link', { name: /^Display/ }).click();
    await expect(panel.getByLabel('Theme')).toBeVisible();
    await panel.getByRole('heading', { level: 2 }).blur();
    await saveScreenshot(panel, 'settings-display');
  });
});

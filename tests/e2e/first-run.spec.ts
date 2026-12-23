import type { Page, Worker } from '@playwright/test';
import { defaultSettings } from '../../src/lib/storage/settings';
import { searchResponse } from '../fixtures/github';
import { expect, saveScreenshot, test } from './fixtures';
import { openSettingsPage } from './helpers/listAssertions';
import { nodesFor } from './helpers/listData';

const offer = (page: Page) =>
  page.getByRole('region', { name: 'Notify me when a pull request needs me?' });
const stored = (serviceWorker: Worker) =>
  serviceWorker.evaluate(() => chrome.storage.local.get(['settings', 'panelState']));

test.beforeEach(async ({ github, signIn, seedStorage, serviceWorker, poll }) => {
  github.onGraphQL('ProwlSearch', (variables) =>
    searchResponse(nodesFor(variables.query), variables),
  );
  await signIn();
  // A first sign-in: the offer has not been answered on this device.
  await serviceWorker.evaluate(() => chrome.storage.local.remove('panelState'));
  await seedStorage({ settings: defaultSettings() });
  await poll();
});

test('fresh install lands on the list, with a one-time offer of notifications', async ({
  openPanel,
  serviceWorker,
  expectNoA11yViolations,
}) => {
  const page = await openPanel();
  await expect(page.getByRole('main', { name: 'Pull requests' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible();
  await expect(offer(page)).toContainText('A desktop notification when a review is asked of you');
  await expectNoA11yViolations(page);
  await saveScreenshot(page, 'notify-offer');

  await offer(page).getByRole('button', { name: 'Not now' }).click();
  await expect(offer(page)).toHaveCount(0);
  await expect(page.getByRole('main', { name: 'Pull requests' })).toBeFocused();
  await expect
    .poll(async () => (await stored(serviceWorker)).panelState)
    .toMatchObject({ notifyOfferDismissed: true });
  expect((await stored(serviceWorker)).settings).toMatchObject({
    notifications: { enabled: false },
  });
  await page.reload();
  await expect(page.getByRole('main', { name: 'Pull requests' })).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
});

test('"Enable" turns on notifications for the events that ask something of you', async ({
  openPanel,
  serviceWorker,
}) => {
  const page = await openPanel();
  await offer(page).getByRole('button', { name: 'Enable' }).click();
  await expect(page.getByText('Notifications on. Choose the events in Settings.')).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  expect((await stored(serviceWorker)).settings).toMatchObject({
    notifications: { ...defaultSettings().notifications, enabled: true },
  });
  await openSettingsPage(page, 'Notifications and badge');
  await expect(page.getByRole('switch', { name: /^Desktop notifications/ })).toBeChecked();
  await expect(page.getByRole('switch', { name: /^Ready to merge/ })).toBeChecked();
});

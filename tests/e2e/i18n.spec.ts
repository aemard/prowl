import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { searchResponse } from '../fixtures/github';
import { expect, saveScreenshot, test } from './fixtures';

for (const locale of ['ja', 'zh-CN', 'zh-TW', 'fr', 'de', 'es', 'it']) {
  test.describe(`Chrome language ${locale}`, () => {
    test.use({ locale });
    test('localizes the manifest, onboarding and settings with navigable headings', async ({
      serviceWorker,
      openPanel,
      signIn,
      expectNoA11yViolations,
      github,
    }) => {
      github.onGraphQL('ProwlSearch', (variables) => searchResponse([], variables));
      const code = locale === 'it' ? 'en' : locale.replace('-', '_');
      const messages: Record<string, { message: string }> = JSON.parse(
        readFileSync(
          resolve(import.meta.dirname, `../../public/_locales/${code}/messages.json`),
          'utf8',
        ),
      );
      const native = await serviceWorker.evaluate(() => ({
        locale: chrome.i18n.getUILanguage(),
        settings: chrome.i18n.getMessage('settings'),
        description: chrome.runtime.getManifest().description,
        formatted: chrome.i18n.getMessage('hiddenUntilTomorrow', ['feature/$1']),
      }));
      expect(native.locale.toLowerCase()).toBe(locale.toLowerCase());
      expect(native.settings).toBe(messages.settings?.message);
      expect(native.description).toBe(messages.extensionDescription?.message);
      expect(native.formatted).toBe(
        messages.hiddenUntilTomorrow?.message.replace('$P1$', 'feature/$1'),
      );

      const onboarding = await openPanel();
      await expect(
        onboarding.getByRole('heading', {
          name: messages.seeYourPullRequestsHere?.message,
          exact: true,
        }),
      ).toBeVisible();
      expect(await onboarding.locator('html').getAttribute('lang')).toBe(
        messages.languageTag?.message,
      );
      await signIn();
      const settings = await openPanel('#/settings');
      await expect(
        settings.getByRole('heading', { name: messages.settings?.message, exact: true }),
      ).toBeVisible();
      for (const theme of ['light', 'dark'] as const) {
        await settings.emulateMedia({ colorScheme: theme });
        await expectNoA11yViolations(settings);
      }
      if (locale === 'ja') {
        await settings.emulateMedia({ colorScheme: 'light' });
        await saveScreenshot(settings, 'settings-ja');
      }
      await settings.setViewportSize({ width: 320, height: 760 });
      expect(
        await settings.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await settings.getByRole('navigation').getByRole('link').first().click();
      await expect(
        settings.getByRole('heading', { level: 2, name: messages.sections?.message, exact: true }),
      ).toBeFocused();
    });
  });
}

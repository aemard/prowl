import { expect, test } from './fixtures';
import { busySettings } from './helpers/settingsData';

/** `SETTINGS_PAGES` of the router, which cannot load outside a page (it reads `location`). */
const SETTINGS_PAGES = [
  'sections',
  'repositories',
  'notifications',
  'display',
  'shortcuts',
  'refresh',
  'ai',
  'account',
  'privacy',
];

/** Runs in the page: controls that cover their label's text, or leave their card's padding. */
function misplacedControls(): string[] {
  const found: string[] = [];
  for (const card of document.querySelectorAll('.settings-group')) {
    const right =
      card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
    for (const control of card.querySelectorAll('button, select, input, .ui-field__label')) {
      if (control.getBoundingClientRect().right > right + 1)
        found.push(`${control.textContent}: out`);
    }
    for (const field of card.querySelectorAll(':scope > .ui-field')) {
      const label = field.querySelector('.ui-field__label');
      const control = field.querySelector('select, input');
      if (!label || !control) continue;
      const text = document.createRange();
      text.selectNodeContents(label);
      if (text.getBoundingClientRect().right > control.getBoundingClientRect().left) {
        found.push(`${label.textContent}: covered`);
      }
    }
  }
  return found;
}

test.beforeEach(async ({ signIn }) => {
  await signIn({ scopes: ['repo', 'read:org'] });
});

test('every page is accessible and fits the panel, down to 320 px', async ({
  openPanel,
  seedStorage,
  expectNoA11yViolations,
}) => {
  await seedStorage({ settings: busySettings });
  const panel = await openPanel('#/settings');
  await panel.setViewportSize({ width: 320, height: 760 });
  for (const page of SETTINGS_PAGES) {
    await panel.evaluate((hash) => {
      location.hash = hash;
    }, `#/settings/${page}`);
    await expect(panel.getByRole('link', { name: 'Back to settings' })).toBeVisible();
    await expectNoA11yViolations(panel);
    expect(
      await panel.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      page,
    ).toBe(true);
  }
});

for (const language of ['en', 'ja', 'zh-CN', 'zh-TW', 'fr', 'de', 'es'] as const) {
  test(`every control stays clear of its label and its card at 320 px (${language})`, async ({
    openPanel,
    seedStorage,
  }) => {
    await seedStorage({ settings: { ...busySettings, language } });
    const panel = await openPanel('#/settings');
    await panel.setViewportSize({ width: 320, height: 700 });
    for (const page of SETTINGS_PAGES) {
      await panel.evaluate((hash) => {
        location.hash = hash;
      }, `#/settings/${page}`);
      await expect(panel.locator('.settings__bar')).toBeVisible();
      expect(await panel.evaluate(misplacedControls), page).toEqual([]);
    }
  });
}

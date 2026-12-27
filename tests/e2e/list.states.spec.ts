import type { Section } from '../../src/lib/model';
import { defaultSettings } from '../../src/lib/storage/settings';
import { searchResponse } from '../fixtures/github';
import { expect, saveScreenshot, test } from './fixtures';
import { allSections, tabNames } from './helpers/listAssertions';
import { nodesFor } from './helpers/listData';

test.describe('other states', () => {
  test('shows a skeleton until the first poll has produced a snapshot', async ({
    github,
    openPanel,
    seedStorage,
    signIn,
    expectNoA11yViolations,
  }) => {
    // The worker's install-time poll can start once `auth` is stored: keep any poll in flight
    // (GitHub never answers the search) so it cannot end the skeleton before the checks below.
    github.onGraphQL('ProwlSearch', () => new Promise<never>(() => undefined));
    await signIn();
    await seedStorage({
      pollState: {
        lastAttemptAt: null,
        lastSuccessAt: null,
        nextAllowedAt: null,
        consecutiveFailures: 0,
        rateLimit: null,
        lastError: null,
        inFlight: true,
      },
    });
    const panel = await openPanel();
    await expect(panel.getByRole('status', { name: 'Loading pull requests' })).toBeVisible();
    await expectNoA11yViolations(panel);
  });

  test('explains an empty section, and a list with no sections turned on', async ({
    github,
    openPanel,
    seedStorage,
    signIn,
    poll,
    expectNoA11yViolations,
  }) => {
    github.onGraphQL('ProwlSearch', (variables) => searchResponse([], variables));
    await signIn();
    await poll();
    const panel = await openPanel();
    await expect(panel.getByRole('heading', { name: 'Nothing to do' })).toBeVisible();
    await expect(panel.getByText('Pull requests you open will show up here.')).toBeVisible();
    await expect(panel.getByRole('tablist')).toHaveCount(0);
    await expectNoA11yViolations(panel);
    const cat = panel.locator('.sleeping-cat');
    const eyes = cat.locator('.sleeping-cat__eyes');
    await expect
      .poll(() => cat.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBe(400);
    const box = await cat.boundingBox();
    await panel.mouse.move((box?.x ?? 0) + 90, (box?.y ?? 0) + 70);
    await expect(eyes).toHaveCSS('opacity', '1');
    await expect(cat).not.toHaveClass(/awake/); // asleep again, with the pointer still there
    await panel.emulateMedia({ reducedMotion: 'reduce' });
    await saveScreenshot(panel, 'list-empty');

    const off = defaultSettings().sections.map((section) => ({ ...section, enabled: false }));
    await seedStorage({ settings: { groupByRepo: false, sections: off } });
    await expect(panel.getByRole('heading', { name: 'No sections turned on' })).toBeVisible();
    await expectNoA11yViolations(panel);
    await panel.getByRole('link', { name: 'Open settings' }).click();
    await expect(panel.getByRole('heading', { name: 'Sections' })).toBeVisible();
  });

  test('shows why a section failed to load next to the ones that did', async ({
    github,
    openPanel,
    seedStorage,
    signIn,
    poll,
    expectNoA11yViolations,
  }) => {
    github.onGraphQL('ProwlSearch', (variables) =>
      searchResponse(nodesFor(variables.query), variables),
    );
    const custom: Section = {
      id: 'custom-1',
      kind: 'custom',
      label: 'Stale',
      enabled: true,
      query: 'is:issue stale',
    };
    await seedStorage({
      settings: { groupByRepo: false, sections: [...allSections().slice(0, 1), custom] },
    });
    await signIn();
    await poll();

    const panel = await openPanel();
    // Review requested is on by default and is appended when the list omits it.
    expect(await tabNames(panel)).toEqual(['Mine8', 'StaleCould not load', 'Review3']);
    await panel.getByRole('tab', { name: /Stale/ }).click();
    await expect(panel.getByText(/Could not load “Stale”/)).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Nothing to do' })).toHaveCount(0);
    await expectNoA11yViolations(panel);
  });
});

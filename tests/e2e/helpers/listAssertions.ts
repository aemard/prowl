import type { Locator, Page, Worker } from '@playwright/test';
import type { PrLocalState, Section } from '../../../src/lib/model';
import { defaultSettings } from '../../../src/lib/storage/settings';
import { prId } from '../../fixtures/github';
import { expect } from '../fixtures';

/** Every preset but Team reviews, whose data and tests live in teams.spec.ts. */
export const allSections = (): Section[] =>
  defaultSettings().sections.map((section) => ({
    ...section,
    // "Your turn" has its own spec (your-turn.spec.ts); these lists follow the searched sections.
    enabled: section.kind !== 'team_review_requested' && section.kind !== 'your_turn',
  }));

/** Ids of the authored PRs, newest activity first (the default sort). */
export const AUTHORED = {
  checkout: prId(2481, 'acme/web'),
  rateLimit: prId(912, 'acme/api'),
  draft: prId(905, 'acme/api'),
  conflicts: prId(377, 'acme/mobile'),
  badges: prId(58, 'octo/docs'),
  deps: prId(1042, 'northwind-engineering/internal-platform-services-monorepo'),
  contrast: prId(2470, 'acme/web'),
  /** No commit for 34 days: still visible. */
  stale: prId(2311, 'acme/web'),
};

export const tabNames = (panel: Page) => panel.getByRole('tab').allTextContents();
export const box = async (locator: Locator) =>
  (await locator.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
/** Top and bottom edges of the section bar, in CSS px from the top of the panel. */
export const barTop = async (panel: Page) => (await box(panel.locator('[data-bottom-bar]'))).y;
export const barBottom = async (panel: Page) => {
  const bar = await box(panel.locator('[data-bottom-bar]'));
  return bar.y + bar.height;
};
export const linkFor = (panel: Page, title: RegExp) => panel.getByRole('link', { name: title });
/** The card (`li`) of the pull request whose title link matches. */
export const cardFor = (panel: Page, title: RegExp) =>
  panel.locator('.pr-card', { has: linkFor(panel, title) });
export const stored = (worker: Worker) =>
  worker.evaluate(() => chrome.storage.local.get('prLocal') as Promise<{ prLocal?: PrLocalState }>);

/** Collects what the side panel sends to the service worker. */
export async function recordMessages(worker: Worker) {
  await worker.evaluate(() => {
    const received: { type: string; prIds?: string[] }[] = [];
    Object.assign(globalThis, { received });
    chrome.runtime.onMessage.addListener((message) => {
      received.push(message);
    });
  });
  return () =>
    worker.evaluate(
      () => (globalThis as unknown as { received: { type: string; prIds?: string[] }[] }).received,
    );
}

export const customSection = (id: string, label: string): Section => ({
  id,
  kind: 'custom',
  label,
  enabled: true,
  query: 'label:none',
});

export const sectionBarFits = (panel: Page) =>
  panel.evaluate(() => {
    const page = document.documentElement;
    const items = [...document.querySelectorAll('[data-bottom-bar] button')];
    return (
      page.scrollWidth <= page.clientWidth &&
      items.every((item) => {
        const { left, right } = item.getBoundingClientRect();
        return left >= 0 && right <= page.clientWidth;
      })
    );
  });

export async function expectSectionBarWidths(panel: Page) {
  for (const width of [600, 400, 320]) {
    await panel.setViewportSize({ width, height: 760 });
    expect(await sectionBarFits(panel), `${width} px`).toBe(true);
  }
}

export async function expectRepositoryKeyboardFolding(
  panel: Page,
  header: (repo: string) => Locator,
  rateLimit: RegExp,
) {
  // Folding: no cards, still counted, state on the button; Space does it from the keyboard.
  await header('acme/api').focus();
  await panel.keyboard.press('Space');
  await expect(header('acme/api')).toHaveAttribute('aria-expanded', 'false');
  await expect(cardFor(panel, rateLimit)).toHaveCount(0);
  // Five groups and six cards: the folded group's two are gone.
  await expect(panel.getByRole('listitem')).toHaveCount(5 + 6);
  await expect(panel.getByRole('tab', { selected: true })).toHaveText('Mine8');
  await expect(header('acme/api')).toBeFocused();

  // j / k go from card to card across the headers, past the folded group.
  await panel.getByRole('button', { name: /^Details for Dark mode: fix contrast/ }).focus();
  await panel.keyboard.press('j');
  await expect(
    panel.getByRole('button', { name: /^Details for Experiment: lazy-load/ }),
  ).toBeFocused();
  await panel.keyboard.press('j');
  await expect(
    panel.getByRole('button', { name: /^Details for Fix crash when rotating/ }),
  ).toBeFocused();
  await panel.keyboard.press('k');
  await expect(
    panel.getByRole('button', { name: /^Details for Experiment: lazy-load/ }),
  ).toBeFocused();
  await panel.keyboard.press('k');
  await expect(panel.getByRole('button', { name: /^Details for Dark mode/ })).toBeFocused();
  await header('acme/api').focus();
  await panel.keyboard.press('j');
  await expect(
    panel.getByRole('button', { name: /^Details for Fix crash when rotating/ }),
  ).toBeFocused();
}

/** Goes from the list to the settings page called `name`. */
export async function openSettingsPage(panel: Page, name: string) {
  await panel.getByRole('button', { name: 'Settings', exact: true }).click();
  await panel.getByRole('link', { name: new RegExp(`^${name}`) }).click();
}

export async function enableRepositoryGrouping(panel: Page) {
  // Its own switch in Settings, apart from the sort order.
  await openSettingsPage(panel, 'Display');
  const grouping = panel.getByRole('switch', { name: 'Group pull requests by repository' });
  await expect(grouping).toHaveAttribute('aria-checked', 'false');
  await expect(panel.getByLabel('Sort pull requests by')).toHaveValue('updated');
  await grouping.click();
  await expect(grouping).toHaveAttribute('aria-checked', 'true');
  await expect(panel.getByLabel('Sort pull requests by')).toHaveValue('updated');
  await panel.getByRole('button', { name: 'Back to pull requests' }).click();
}

/**
 * No card cuts its words to stubs: each part of an age ("Opened 9 d ago", "by alice") is either
 * whole on the row or wrapped out of sight, and each label shown keeps at least 4em of its name
 * (the rest join "+N").
 */
export async function expectNoStubs(panel: Page) {
  const stubs = await panel.evaluate(() => {
    const found: string[] = [];
    for (const age of document.querySelectorAll<HTMLElement>('.pr-card__age')) {
      const row = age.getBoundingClientRect();
      for (const part of age.children) {
        const box = part.getBoundingClientRect();
        if (box.top < row.bottom && box.right > row.right + 0.5) found.push(part.textContent ?? '');
      }
    }
    for (const label of document.querySelectorAll<HTMLElement>(
      '.pr-label:not(.pr-label--more, [data-overflow])',
    )) {
      const em = Number.parseFloat(getComputedStyle(label).fontSize);
      if (label.scrollWidth > label.clientWidth && label.offsetWidth < 4 * em - 0.5)
        found.push(label.textContent ?? '');
    }
    return found;
  });
  expect(stubs).toEqual([]);
}

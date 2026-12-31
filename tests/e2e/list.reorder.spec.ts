import type { Page } from '@playwright/test';
import { defaultSettings } from '../../src/lib/storage/settings';
import { closedNode, nodesResponse, searchResponse } from '../fixtures/github';
import { threadNode, threadsResponse } from '../fixtures/threads';
import { expect, test } from './fixtures';
import { mockDetail } from './helpers/detailData';
import { authored } from './helpers/listData';

/** What the user is doing in a card must survive a poll that moves or removes that card. */
let nodes = authored;
let gone: ReturnType<typeof closedNode>[] = [];

/** The next poll finds activity on `number`, which the list then sorts first. */
const bump = (number: number) => {
  nodes = nodes.map((node) =>
    node.number === number ? { ...node, updatedAt: new Date().toISOString() } : node,
  );
};
const cards = (panel: Page) => panel.locator('.pr-list .pr-card');
const cardOf = (panel: Page, title: RegExp) =>
  cards(panel).filter({ has: panel.getByRole('link', { name: title }) });

async function writeReply(panel: Page) {
  const card = cardOf(panel, /^Refactor checkout flow/);
  await card.getByRole('button', { name: /^Details for / }).click();
  await card.getByRole('button', { name: /^Show 4 conversations/ }).click();
  await card.getByRole('button', { name: /^Reply on/ }).click();
  await panel.keyboard.type('Half a ');
  return card.getByRole('textbox');
}

for (const groupByRepo of [false, true])
  test.describe(groupByRepo ? 'grouped by repository' : 'flat', () => {
    test.beforeEach(async ({ github, seedStorage, signIn, poll }) => {
      nodes = authored;
      gone = [];
      github.onGraphQL('ProwlSearch', (variables) => searchResponse(nodes, variables));
      github.onGraphQL('ProwlNodes', ({ ids }) => nodesResponse(ids, gone));
      github.onGraphQL('ProwlReviewThreads', () => threadsResponse([threadNode('1')]));
      mockDetail(github);
      const sections = defaultSettings().sections.map((s) => ({
        ...s,
        enabled: s.kind === 'authored',
      }));
      await seedStorage({ settings: { groupByRepo, sections } });
      await signIn();
      await poll();
    });

    test('a reply keeps the keyboard and its caret when the list reorders', async ({
      openPanel,
      poll,
    }) => {
      const panel = await openPanel();
      const box = await writeReply(panel);
      await expect(cards(panel).first()).toContainText('Refactor checkout flow');
      bump(912);
      await poll();
      await expect(cards(panel).first()).toContainText('Add rate limiting middleware');
      await expect(box).toBeFocused();
      await panel.keyboard.type('thought?');
      await expect(box).toHaveValue('Half a thought?');
      await expect(panel.getByRole('dialog')).toHaveCount(0);
    });

    test('an unsent reply is handed back when its pull request is closed', async ({
      openPanel,
      poll,
    }) => {
      const panel = await openPanel();
      await writeReply(panel);
      const closed = nodes.find(({ number }) => number === 2481);
      nodes = nodes.filter((node) => node !== closed);
      gone = [closedNode(String(closed?.id), { state: 'CLOSED', by: 'bob' })];
      await poll();
      const messages = panel.getByRole('region', { name: 'Messages' });
      await expect(messages).toContainText('Your reply was not sent');
      await expect(messages.getByRole('button', { name: 'Copy', exact: true })).toBeVisible();
    });

    test('an open merge dialog and an open menu stay usable when the list reorders', async ({
      openPanel,
      poll,
    }) => {
      // The first card is the one the DOM moves when another takes its place.
      bump(912);
      await poll();
      const panel = await openPanel();
      const first = cards(panel).first();
      await expect(first).toContainText('Add rate limiting middleware');
      const card = cardOf(panel, /^Add rate limiting middleware/);
      await card.getByRole('button', { name: /^Details for / }).click();
      await card.getByRole('button', { name: /^Merge acme/ }).click();
      const dialog = panel.getByRole('dialog');
      await expect(dialog).toBeVisible();
      bump(2481);
      await poll();
      await expect(first).toContainText('Refactor checkout flow');
      expect(await dialog.evaluate((el) => el.matches(':modal'))).toBe(true);
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await panel.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      await first.getByRole('button', { name: /^More actions/ }).click();
      bump(912);
      await poll();
      await expect(first).toContainText('Add rate limiting middleware');
      await expect(panel.getByRole('menu')).toBeVisible();
      await panel.keyboard.press('Escape');
      await expect(panel.getByRole('menu')).toHaveCount(0);
    });

    test('snoozing the first card leaves focus on a card', async ({ openPanel }) => {
      const panel = await openPanel();
      await cards(panel)
        .first()
        .getByRole('button', { name: /^More actions/ })
        .click();
      await panel.getByRole('menuitem', { name: 'Hide until tomorrow' }).click();
      await expect(cardOf(panel, /^Refactor checkout flow/)).toHaveCount(0);
      await expect(panel.locator('.pr-card__toggle:focus')).toHaveCount(1);
    });
  });

import { prNode, searchResponse } from '../fixtures/github';
import { expect, saveScreenshot, test } from './fixtures';
import { allSections, box, cardFor } from './helpers/listAssertions';
import { ago, by, nodesFor } from './helpers/listData';
import { MOCK_ORIGIN } from './mock-github/server';

const ended = (
  [
    ['MERGED', 2310, 'Bump the session library to 4.0'],
    ['CLOSED', 2207, 'Bump Node to 23'],
  ] as const
).map(([state, number, title]) => ({
  ...prNode({ number, title, state, repository: 'acme/web' }),
  url: `${MOCK_ORIGIN}/acme/web/pull/${number}`,
  author: by('octocat'),
  createdAt: ago(1200),
  updatedAt: ago(1100),
}));

test('searches every section and GitHub at once, from a button in the header', async ({
  github,
  openPanel,
  poll,
  seedStorage,
  signIn,
  expectNoA11yViolations,
}) => {
  // What the search field asks, apart from the sections' own searches: closed ones too.
  const asked: string[] = [];
  github.onGraphQL('ProwlSearch', (variables) => {
    const query = String(variables.query);
    if (!query.includes('involves:@me')) return searchResponse(nodesFor(query), variables);
    asked.push(query);
    return searchResponse(/bump|is:closed/.test(query) ? ended : [], variables);
  });
  await seedStorage({ settings: { groupByRepo: false, sections: allSections() } });
  await signIn();
  await poll();
  const panel = await openPanel();
  await panel.getByRole('button', { name: 'Search pull requests' }).click();
  const search = panel.getByRole('searchbox', { name: 'Search pull requests' });
  await expect(search).toBeFocused();
  // A screen of its own: nothing until something is typed.
  await expect(panel.getByText(/such as is:closed/)).toBeVisible();
  await expect(panel.getByRole('listitem')).toHaveCount(0);
  await expectNoA11yViolations(panel);

  // Title, author, repository, label, number, link and branch, whichever section has it.
  for (const [query, title] of [
    ['checkout', /^Refactor checkout/],
    ['@alice', /^Add keyboard shortcuts/],
    ['#61', /^Document the new webhook/],
    [`${MOCK_ORIGIN}/acme/web/pull/2481/files`, /^Refactor checkout/],
    ['feature-2481', /^Refactor checkout/],
    ['eslint', /^Bump eslint/],
  ] as const) {
    await search.fill(query);
    await expect(panel.getByRole('listitem')).toHaveCount(1);
    await expect(cardFor(panel, title)).toBeVisible();
  }
  await expect(panel.getByRole('tablist')).toHaveCount(0);
  for (const scheme of ['light', 'dark'] as const) {
    await panel.emulateMedia({ colorScheme: scheme });
    await expectNoA11yViolations(panel);
  }
  await panel.emulateMedia({ colorScheme: 'light' });
  // The loaded ones first, then what GitHub adds: here, one merged and one closed.
  await search.fill('bump');
  await expect(panel.getByRole('listitem')).toHaveCount(5);
  await expect(
    cardFor(panel, /^Bump the session/)
      .getByText('Merged', { exact: true })
      .first(),
  ).toBeVisible();
  await expect(
    cardFor(panel, /^Bump Node/)
      .getByText('Closed', { exact: true })
      .first(),
  ).toBeVisible();
  await panel.getByRole('listitem').last().scrollIntoViewIfNeeded();
  for (const scheme of ['dark', 'light'] as const) {
    await panel.emulateMedia({ colorScheme: scheme });
    await expectNoA11yViolations(panel);
  }
  await saveScreenshot(panel, 'search');
  // GitHub's own syntax goes to GitHub alone, in one request once typing pauses.
  asked.length = 0;
  await search.fill('');
  await search.pressSequentially('is:closed');
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  expect(asked).toEqual(['is:pr is:closed involves:@me sort:updated-desc']);

  await search.fill('label-that-does-not-exist');
  await expect(panel.getByRole('heading', { name: 'No matches' })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'Search on GitHub' })).toBeVisible();
  await expectNoA11yViolations(panel);
  await panel.setViewportSize({ width: 320, height: 760 });
  await expectNoA11yViolations(panel);
  await panel.setViewportSize({ width: 400, height: 760 });

  await panel.getByRole('button', { name: 'Back to pull requests' }).click();
  await expect(search).toHaveCount(0);

  // Back to the list, where it was. By key: Playwright scrolls a sticky button before a click.
  const last = panel.getByRole('listitem').last();
  await last.scrollIntoViewIfNeeded();
  const before = await box(last);
  await panel.keyboard.press('/');
  await expect(search).toBeFocused();
  await panel.keyboard.press('Escape');
  await expect(panel.getByRole('listitem')).toHaveCount(8);
  expect(await box(last)).toEqual(before);
});

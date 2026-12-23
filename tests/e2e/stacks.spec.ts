import { defaultSettings } from '../../src/lib/storage/settings';
import { detailNode, detailResponse, headCommit, prNode, searchResponse } from '../fixtures/github';
import { expect, saveScreenshot, test } from './fixtures';
import { expectNoStubs } from './helpers/listAssertions';

const TITLES = [
  'Extract the cart model',
  'Add the payment session client',
  'Add the payment session API',
  'Use the payment session in checkout',
  'Migrate saved carts',
  'Checkout analytics events',
];
const stackEntry = (position: number) => ({
  position,
  stack: { id: 'PRS_7', number: 7, size: TITLES.length, baseRefName: 'main' },
});
/** Positions 1-3 ready, 4 failing CI, 5 waiting on reviews, 6 a draft. */
const member = (position: number) =>
  prNode({
    number: 2469 + position,
    title: TITLES[position - 1],
    repository: 'acme/web',
    stackEntry: stackEntry(position),
    ...(position <= 3 ? { mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED' } : {}),
    ...(position === 4 ? { commits: headCommit({ FAILURE: 1, SUCCESS: 6 }) } : {}),
    ...(position === 5 ? { reviewDecision: 'REVIEW_REQUIRED' } : {}),
    ...(position === 6 ? { isDraft: true } : {}),
  });

test('a GitHub stack is one item: counts, members on a rail, and Merge for the ready bottom', async ({
  github,
  seedStorage,
  signIn,
  poll,
  openPanel,
  expectNoA11yViolations,
}) => {
  github.onGraphQL('ProwlSearch', (variables) =>
    searchResponse(
      [
        member(4),
        prNode({ number: 912, title: 'Add rate limiting middleware', repository: 'acme/api' }),
        member(1),
        member(2),
        member(3),
        member(5),
        member(6),
      ],
      variables,
    ),
  );
  // The base branch merges directly (no merge queue) with the repository's methods.
  github.onGraphQL('ProwlPullRequestDetail', () => detailResponse(detailNode()));
  let merged: unknown;
  github.on('PUT', /^\/repos\/acme\/web\/pulls\/2472\/merge-async$/, ({ body }) => {
    merged = body;
    return { status: 202, body: { status: 'pending', details: { uuid: 'op-1' } } };
  });
  // GitHub merges in the background: the panel follows the operation it accepted.
  github.on('GET', /^\/repos\/acme\/web\/pulls\/2472\/merge-async\/op-1$/, () => ({
    body: { status: 'merged' },
  }));
  const on = ['authored'];
  await seedStorage({
    settings: {
      groupByRepo: false,
      sections: defaultSettings().sections.map((s) => ({ ...s, enabled: on.includes(s.id) })),
    },
  });
  await signIn();
  await poll();
  const panel = await openPanel();
  const stack = panel.locator('.stack-item');
  await expect(stack).toHaveCount(1);
  await expect(stack.getByText('acme/web · stack #7 · 6 pull requests into main')).toBeVisible();
  await expect(stack.getByRole('button', { name: 'Merge 3 of 6' })).toHaveAccessibleDescription(
    'Merge the 3 ready pull requests at the bottom of stack #7',
  );
  // The legend counts in the card chips' words, and the button alone offers the merge.
  await expect(stack.getByRole('img', { name: /^Stack #7/ })).toHaveAccessibleName(
    /^Stack #7, bottom to top: 3 ready to merge, /,
  );
  await expect(stack).not.toContainText('Merge it');

  await stack.getByRole('button', { name: 'Show the pull requests of stack #7' }).click();
  await expect(stack.locator('.pr-card')).toHaveCount(6);
  await expectNoA11yViolations(panel);
  await expectNoStubs(panel);
  await saveScreenshot(panel, 'stack');

  // Compact cards keep their positions on the rail.
  await panel.evaluate(() => {
    document.documentElement.dataset.density = 'compact';
  });
  await expectNoA11yViolations(panel);
  await panel.screenshot({ path: test.info().outputPath('stack-compact.png') });

  // A member's own card merges only through the stack, up to itself.
  await stack.getByRole('button', { name: 'Details for Add the payment session client' }).click();
  await stack.getByRole('button', { name: 'Merge stack #7 up to acme/web#2471' }).click();
  const upTo = panel.getByRole('dialog', { name: 'Merge 2 pull requests' });
  await expect(upTo).toContainText('The 4 above stay open');
  await upTo.getByRole('button', { name: 'Cancel' }).click();

  const opener = stack.getByRole('button', { name: 'Merge 3 of 6' });
  await opener.click();
  const dialog = panel.getByRole('dialog', { name: 'Merge 3 pull requests' });
  await expect(dialog).toContainText('The 3 above stay open');
  await expect(dialog.getByRole('combobox', { name: 'Merge method' })).toBeVisible();
  await expectNoA11yViolations(panel);
  await dialog.getByRole('button', { name: 'Merge 3 pull requests' }).click();
  // Accepted, the dialog closes at once; the toasts follow the merge and focus is back on Merge.
  const toasts = panel.getByRole('region', { name: 'Messages' });
  await expect(toasts).toContainText('GitHub accepted the merge of acme/web#2472');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(toasts).toContainText('Merged acme/web#2472');
  expect(merged).toMatchObject({ merge_action: 'direct_merge' });
  // Every listed head was confirmed on GitHub first: the API pins only the top's.
  const heads = github.requests.find((r) => r.operationName === 'ProwlStackHeads');
  expect(heads?.body).toMatchObject({ variables: { ids: [1, 2, 3].map((n) => member(n).id) } });
});

import { prNode, searchResponse } from '../fixtures/github';
import { expect, test } from './fixtures';

for (const count of [50, 51]) {
  test(`explains coverage only when more results exist (${count} PRs)`, async ({
    github,
    seedStorage,
    signIn,
    poll,
    openPanel,
    expectNoA11yViolations,
  }) => {
    const nodes = Array.from({ length: count }, (_, index) =>
      prNode({
        number: index + 1,
        isDraft: index < 50,
      }),
    );
    github.onGraphQL('ProwlSearch', (variables) => searchResponse(nodes, variables));
    await seedStorage({ settings: { maxPerSection: 50 } });
    await signIn();
    await poll();
    const panel = await openPanel();
    // Your turn opens first; coverage belongs to a searched section.
    await panel.getByRole('tab', { name: /^Mine/ }).click();
    const coverage = panel.getByLabel('List coverage');
    if (count === 50) {
      await expect(coverage).toHaveCount(0);
    } else {
      await expect(coverage).toContainText('50 loaded ·');
      await expect(coverage.getByRole('link', { name: 'View on GitHub' })).toBeVisible();
      await panel.getByRole('searchbox').fill('unloaded-result');
      await expect(
        panel.getByText(/This search only covers the loaded pull requests/),
      ).toBeVisible();
    }
    await expectNoA11yViolations(panel);
  });
}

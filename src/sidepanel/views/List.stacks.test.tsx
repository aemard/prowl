import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../../tests/fixtures/http';
import type { PullRequest } from '../../lib/model';
import { stubStackMergeFetch } from '../../test/githubFetch';
import { buildAuth, buildDetail, buildSnapshotOf } from '../../test/panel';
import { toasts } from '../components/ui/Toast';
import { detailKey, details } from '../state/prDetail';
import { openStacks } from '../state/stacks';
import { auth, snapshot } from '../state/store';
import { ListView } from './List';
import { pr, withSections } from './List.test-support';

const ready = { mergeStateStatus: 'clean', reviewDecision: 'approved' } as const;
const member = (position: number, overrides: Partial<PullRequest> = {}) =>
  pr(10 + position, {
    title: `Part ${position}`,
    stack: { id: 'S7', number: 7, size: 4, position, base: 'main' },
    ...overrides,
  });

describe('GitHub stacks in the list', () => {
  beforeEach(() => {
    auth.value = buildAuth();
    withSections(['authored']);
    snapshot.value = buildSnapshotOf({
      authored: [
        member(3, { isDraft: true }),
        pr(1, { title: 'On its own' }),
        member(1, ready),
        member(2, ready),
      ],
    });
  });
  afterEach(() => {
    openStacks.value = [];
    toasts.value = [];
    details.value = {};
    auth.value = undefined;
    vi.unstubAllGlobals();
  });

  /** The stack item, once its chunk has loaded. */
  const stackItem = async () => {
    await screen.findByRole('img', { name: /^Stack #7/ });
    const stack = document.querySelector<HTMLElement>('.stack-item');
    if (!stack) throw new Error('no stack item');
    return stack;
  };

  it('shows a stack as one item with its counts, and its members only once opened', async () => {
    render(<ListView />);
    const stack = await stackItem();
    expect(
      within(stack).getByText('acme/widgets · stack #7 · 4 pull requests into main'),
    ).toBeTruthy();
    // The link opens the bottom PR: it is named by that PR, the rest is text beside it.
    expect(within(stack).getByRole('link', { name: 'Part 1' })).toBeTruthy();
    expect(stack.querySelector('.stack-item__title')?.textContent).toBe('Part 1, and 3 more');
    expect(within(stack).getByRole('img').getAttribute('aria-label')).toBe(
      'Stack #7, bottom to top: 2 ready to merge, 1 draft',
    );
    expect(stack.querySelectorAll('.pr-card')).toHaveLength(0);
    expect(screen.getByRole('link', { name: /^On its own/ })).toBeTruthy();

    fireEvent.click(
      within(stack).getByRole('button', { name: 'Show the pull requests of stack #7' }),
    );
    const cards = [...stack.querySelectorAll<HTMLElement>('.pr-card')];
    expect(cards.map((card) => card.dataset.stackPosition)).toEqual(['3', '2', '1']);
    expect(within(stack).getByText('1 more in this stack is not in your sections.')).toBeTruthy();
  });

  it('merges the ready bottom of the stack through GitHub, after a confirmation', async () => {
    const { merges } = stubStackMergeFetch(() => jsonResponse({ status: 'merged' }));
    // The top's detail, as read for the dialog: no merge queue on main.
    const top = member(2, ready);
    details.value = { [top.id]: { key: detailKey(top), loading: false, detail: buildDetail() } };
    render(<ListView />);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Merge 2 of 4',
        description: 'Merge the 2 ready pull requests at the bottom of stack #7',
      }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Merge 2 pull requests' });
    expect(dialog.textContent).toContain('The 2 above stay open');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Merge 2 pull requests' }));
    await waitFor(() => expect(toasts.value.at(-1)?.message).toBe('Merged acme/widgets#12'));
    const [url, init] = merges()[0] as [string, RequestInit];
    expect(url).toMatch(/\/repos\/acme\/widgets\/pulls\/12\/merge-async$/);
    expect(JSON.parse(String(init.body))).toMatchObject({ merge_action: 'direct_merge' });
  });

  it('counts every member it knows, while opened it lists only what the section shows', async () => {
    snapshot.value = buildSnapshotOf({
      authored: [member(1, ready), pr(1, { title: 'On its own' })],
      review: [member(2, ready), member(3, { isDraft: true })],
    });
    render(<ListView />);
    const stack = await stackItem();
    expect(within(stack).getByRole('img').getAttribute('aria-label')).toBe(
      'Stack #7, bottom to top: 2 ready to merge, 1 draft',
    );
    expect(within(stack).getByRole('button', { name: 'Merge 2 of 4' })).toBeTruthy();
    // The legend says the same in the card chips' words; the Merge button alone offers the
    // merge, no "Merge it" chip beside it.
    const legend = [...stack.querySelectorAll('.stack-item__counts li')].map(
      (li) => li.textContent,
    );
    expect(legend).toEqual(['2 ready to merge', '1 draft']);
    expect(within(stack).queryByText(/Merge it/)).toBeNull();
    fireEvent.click(
      within(stack).getByRole('button', { name: 'Show the pull requests of stack #7' }),
    );
    expect([...stack.querySelectorAll<HTMLElement>('.pr-card')]).toHaveLength(1);
    expect(
      within(stack).getByText(
        '2 more in this stack are not shown here: another section or the filter has them.',
      ),
    ).toBeTruthy();
    expect(within(stack).getByText('1 more in this stack is not in your sections.')).toBeTruthy();
  });

  it('says it is your turn in the chips, not only what to do', async () => {
    snapshot.value = buildSnapshotOf({
      authored: [
        member(1, {
          author: { login: 'octocat', avatarUrl: '', isBot: false },
          checks: { state: 'failure', total: 1, passed: 0, failed: 1, pending: 0, neutral: 0 },
        }),
      ],
    });
    render(<ListView />);
    const stack = await stackItem();
    expect(stack.querySelector('.pr-card__chips')?.textContent).toBe('Your turn: Fix CI · #11');
  });
});

import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../../tests/fixtures/http';
import type { PullRequest } from '../../lib/model';
import { buildAuth, buildPullRequest } from '../../test/panel';
import { pendingActions } from '../state/prActions';
import { auth } from '../state/store';
import { MaintenanceActions } from './MaintenanceActions';
import { toasts } from './ui/Toast';

const base = buildPullRequest({});
const failing = { ...base.checks, state: 'failure' as const, failed: 2 };
const show = (overrides: Partial<PullRequest> = {}) =>
  render(<MaintenanceActions pr={{ ...base, ...overrides }} />);
const toastTexts = () => toasts.value.map(({ message, tone }) => `${tone}: ${message}`);

describe('MaintenanceActions', () => {
  beforeEach(() => {
    auth.value = buildAuth('octocat');
  });

  afterEach(() => {
    auth.value = undefined;
    pendingActions.value = {};
    toasts.value = [];
    vi.unstubAllGlobals();
  });

  it('offers a re-run only for failed checks on an open PR the viewer can write to', () => {
    show({ checks: failing, viewerCanMerge: true });
    expect(screen.getByRole('button', { name: /^Re-run failed checks acme/ })).toBeTruthy();
    show({
      checks: failing,
      viewerCanMerge: false,
      author: { login: 'someone', avatarUrl: '', isBot: false },
    });
    show({ checks: failing, viewerCanMerge: true, state: 'merged' });
    show({ viewerCanMerge: true });
    // Failed commit statuses and runs waiting for an action cannot be re-run.
    show({ checks: { ...failing, rerunnable: 0 }, viewerCanMerge: true });
    expect(screen.getAllByRole('button', { name: /^Re-run/ })).toHaveLength(1);
  });

  it('pins a re-run to the head the card shows', async () => {
    const node = {
      headRefOid: 'f'.repeat(40),
      repository: { owner: { login: 'acme' }, name: 'web' },
      commits: { nodes: [] },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ data: { node } })),
    );
    show({ checks: { ...failing, rerunnable: 1 }, viewerCanMerge: true });
    fireEvent.click(screen.getByRole('button', { name: /^Re-run failed checks acme/ }));
    await waitFor(() =>
      expect(toastTexts()[0]).toBe(
        'danger: Re-run failed checks failed: The head commit changed. Refresh and try again.',
      ),
    );
  });

  it('labels the draft toggle by state, for the author or a writer', () => {
    show({
      isDraft: true,
      viewerCanMerge: false,
      author: { login: 'OctoCat', avatarUrl: '', isBot: false },
    });
    expect(screen.getByRole('button', { name: /^Ready for review acme/ })).toBeTruthy();
    show({
      isDraft: false,
      viewerCanMerge: true,
      author: { login: 'someone', avatarUrl: '', isBot: false },
    });
    expect(screen.queryByRole('button', { name: /^Convert to draft acme/ })).toBeNull();
    show({ viewerCanMerge: false, author: { login: 'someone', avatarUrl: '', isBot: false } });
    expect(screen.getAllByRole('button', { name: /draft|review/ })).toHaveLength(1);
  });

  it('renders nothing when signed out', () => {
    auth.value = undefined;
    const { container } = show({ checks: failing, viewerCanMerge: true });
    expect(container.innerHTML).toBe('');
  });

  it('runs the toggle through GitHub and reports it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } },
        }),
      ),
    );
    show({ isDraft: true, viewerCanMerge: true });
    fireEvent.click(screen.getByRole('button', { name: /^Ready for review acme/ }));
    await waitFor(() => expect(toastTexts()[0]).toMatch(/^success: Marked ready for review:/));
  });

  it('runs a re-run and reports what GitHub refused', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ data: { node: null } })),
    );
    show({ checks: failing, viewerCanMerge: true });
    fireEvent.click(screen.getByRole('button', { name: /^Re-run failed checks acme/ }));
    await waitFor(() =>
      expect(toastTexts()[0]).toBe(
        'danger: Re-run failed checks failed: GitHub did not find the pull request.',
      ),
    );
  });

  it('offers to update a branch that is behind, to whoever may push to it', () => {
    show({ mergeStateStatus: 'behind', viewerCanUpdate: true });
    expect(screen.getByRole('button', { name: /^Update branch acme/ })).toBeTruthy();
    show({ mergeStateStatus: 'behind', viewerCanUpdate: false });
    show({ mergeStateStatus: 'clean', viewerCanUpdate: true });
    show({ mergeStateStatus: 'behind', viewerCanUpdate: true, state: 'closed' });
    expect(screen.getAllByRole('button', { name: /^Update branch/ })).toHaveLength(1);
  });

  it.each([
    ['Update with a merge commit', 'MERGE'],
    ['Update with a rebase', 'REBASE'],
  ])('updates the branch using %s, pinned to the head', async (label, method) => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)).variables);
        return jsonResponse({
          data: { updatePullRequestBranch: { pullRequest: { headRefOid: 'new' } } },
        });
      }),
    );
    show({ mergeStateStatus: 'behind', viewerCanUpdate: true });
    fireEvent.click(screen.getByRole('button', { name: /^Update branch acme/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: label }));
    await waitFor(() => expect(toastTexts()[0]).toMatch(/^success: Updated the branch of /));
    expect(bodies).toEqual([{ id: base.id, oid: base.headSha, method }]);
  });
});

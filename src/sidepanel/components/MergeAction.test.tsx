import { act, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { graphqlError, jsonResponse } from '../../../tests/fixtures/http';
import type { PullRequest } from '../../lib/model';
import { fakeChrome } from '../../test/chrome';
import { pendingActions } from '../state/prActions';
import { auth } from '../state/store';
import { MergeAction } from './MergeAction';
import {
  choose,
  commitTitle,
  confirm,
  dialog,
  merged,
  method,
  opener,
  poll,
  pr,
  resetMergeTest,
  setupMergeTest,
  show,
  stubGitHub,
  toastTexts,
} from './MergeAction.test-support';
import { toasts } from './ui/Toast';

beforeEach(setupMergeTest);

/** The dialog's "Not ready:" list, line by line. */
const blockers = () =>
  within(within(dialog()).getByRole('list', { name: 'Not ready:' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);
afterEach(resetMergeTest);

describe('when the button shows', () => {
  it('keeps GitHub blockers and auto-merge visible despite approved reviews and green checks', () => {
    show({
      viewerCanMergeAsAdmin: true,
      reviewDecision: 'approved',
      mergeStateStatus: 'blocked',
      autoMergeAllowed: true,
    });
    expect(opener().getAttribute('data-variant')).toBe('secondary');
    expect(opener().textContent).toBe('Merge without waiting');
    fireEvent.click(opener());
    expect(dialog().textContent).toContain(
      'You can bypass the branch rules for this pull request.',
    );
    expect(blockers()).toEqual(['Blocked by branch rules']);
    expect(within(dialog()).getByRole('button', { name: 'Enable auto-merge' })).toBeTruthy();
  });

  it('shows for someone who can merge an open pull request, whoever wrote it', () => {
    show();
    expect(opener().textContent).toBe('Merge');
    show({ author: { login: 'octocat', avatarUrl: '', isBot: false } });
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('is emphasized only when the pull request is ready to merge', () => {
    const { rerender } = show();
    expect(opener().getAttribute('data-variant')).toBe('primary');
    const blocked: PullRequest = {
      ...pr,
      viewerCanMergeAsAdmin: true,
      reviewDecision: 'changes_requested',
      mergeStateStatus: 'blocked',
    };
    rerender(<MergeAction pr={blocked} />);
    expect(opener().getAttribute('data-variant')).toBe('secondary');
  });

  it.each<[string, Partial<PullRequest>]>([
    ['the viewer cannot merge', { viewerCanMerge: false }],
    ['it is merged', { state: 'merged' }],
    ['it is closed', { state: 'closed' }],
    ['it is a draft', { isDraft: true }],
  ])('is hidden when %s', (_name, overrides) => {
    const { container } = show(overrides);
    expect(container.textContent).toBe('');
  });

  it('is hidden while signed out', () => {
    auth.value = undefined;
    const { container } = show();
    expect(container.textContent).toBe('');
  });
});

describe('the confirmation', () => {
  it('names the pull request and its target branch, and does not merge by itself', () => {
    const sent = stubGitHub(() => jsonResponse({ data: merged }));
    show();
    fireEvent.click(opener());
    expect(dialog().textContent).toContain('Merge acme/widgets#1 into release.');
    expect(dialog().textContent).toContain('Improve the widgets');
    expect(dialog().getAttribute('aria-describedby')).toBeTruthy();
    // A dialog on a destructive action does not put the confirm button under the cursor's Enter.
    expect(document.activeElement).toBe(method());
    expect(sent).toEqual([]);
  });

  it('repeats what still blocks the merge, which the dialog hides on the card', () => {
    show({
      viewerCanMergeAsAdmin: true,
      reviewDecision: 'changes_requested',
      reviews: [
        {
          id: 'R_1',
          author: 'alice',
          isBot: false,
          state: 'changes_requested',
          submittedAt: pr.updatedAt,
        },
      ],
      mergeStateStatus: 'behind',
    });
    fireEvent.click(opener());
    // Each line as the card words it, so no locale's casing or punctuation is rewritten.
    expect(blockers()).toEqual(['Changes requested by alice', 'Behind release']);
  });

  it('says nothing more when the pull request is ready to merge', () => {
    show({ mergeStateStatus: 'clean', mergeable: 'mergeable' });
    fireEvent.click(opener());
    expect(within(dialog()).queryByRole('list', { name: 'Not ready:' })).toBeNull();
  });

  it('lists only the methods the repository allows, starting on its default', () => {
    show({ allowedMergeMethods: ['squash', 'rebase'], defaultMergeMethod: 'rebase' });
    fireEvent.click(opener());
    const options = within(method()).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Squash and merge',
      'Rebase and merge',
    ]);
    expect((method() as HTMLSelectElement).value).toBe('rebase');
  });

  it('falls back to the first allowed method when the default is not allowed', () => {
    show({ allowedMergeMethods: ['squash'], defaultMergeMethod: 'merge' });
    fireEvent.click(opener());
    expect(within(dialog()).queryByRole('combobox')).toBeNull();
    expect(within(dialog()).getByRole('button', { name: 'Squash and merge' })).toBeTruthy();
  });

  it('can be cancelled, sending nothing', () => {
    const sent = stubGitHub(() => jsonResponse({ data: merged }));
    show();
    fireEvent.click(opener());
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(opener());
    act(() => {
      dialog().dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent).toEqual([]);
  });

  it('takes no commit title for a rebase and says why', () => {
    show({ allowedMergeMethods: ['merge', 'rebase'] });
    fireEvent.click(opener());
    expect(commitTitle()).toBeTruthy();
    choose('rebase');
    expect(within(dialog()).queryByRole('textbox')).toBeNull();
    expect(dialog().textContent).not.toContain('Commits are kept as they are');
  });
});

describe('merging', () => {
  it('sends the chosen method, the head commit and the title, then toasts and polls', async () => {
    const sent = stubGitHub(() => jsonResponse({ data: merged }));
    const send = vi.spyOn(fakeChrome().runtime, 'sendMessage');
    show({ allowedMergeMethods: ['merge', 'squash', 'rebase'], headSha: 'b'.repeat(40) });
    fireEvent.click(opener());
    choose('squash');
    fireEvent.input(commitTitle(), { target: { value: ' Improve widgets (#1) ' } });
    fireEvent.click(confirm());
    await waitFor(() => expect(toastTexts()).toEqual(['success: Merged acme/widgets#1']));
    expect(sent).toEqual([
      {
        operation: 'ProwlMerge',
        variables: {
          id: pr.id,
          method: 'SQUASH',
          oid: 'b'.repeat(40),
          headline: 'Improve widgets (#1)',
        },
      },
    ]);
    expect(send).toHaveBeenCalledWith(poll);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(pendingActions.value).toEqual({});
  });

  it('merges with the default method and no title when nothing was changed', async () => {
    const sent = stubGitHub(() => jsonResponse({ data: merged }));
    show({ defaultMergeMethod: 'squash' });
    fireEvent.click(opener());
    fireEvent.click(confirm());
    await waitFor(() => expect(toasts.value).toHaveLength(1));
    expect(sent[0]?.variables).toEqual({ id: pr.id, method: 'SQUASH', oid: pr.headSha });
  });

  it('cannot be closed, edited or sent twice while it runs', async () => {
    let finish: (response: Response) => void = () => {};
    const sent = stubGitHub(() => new Promise<Response>((resolve) => (finish = resolve)));
    show();
    fireEvent.click(opener());
    fireEvent.click(confirm());
    await waitFor(() => expect(confirm().getAttribute('aria-busy')).toBe('true'));
    expect((method() as HTMLSelectElement).disabled).toBe(true);
    expect((commitTitle() as HTMLInputElement).readOnly).toBe(true);
    expect(
      (within(dialog()).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(confirm());
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close (available once sent)' }));
    act(() => {
      dialog().dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(screen.queryByRole('dialog')).not.toBeNull();
    expect(sent).toHaveLength(1);

    await act(async () => finish(jsonResponse({ data: merged })));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('forgets the title once merged, and keeps the choices after a refusal', async () => {
    let answer = () => jsonResponse({ data: null, errors: [graphqlError('UNPROCESSABLE', 'No')] });
    stubGitHub(() => answer());
    show({ allowedMergeMethods: ['merge', 'squash'] });
    fireEvent.click(opener());
    choose('squash');
    fireEvent.input(commitTitle(), { target: { value: 'Title' } });
    fireEvent.click(confirm());
    await waitFor(() => expect(within(dialog()).getByRole('alert').textContent).toBe('No'));
    expect((method() as HTMLSelectElement).value).toBe('squash');
    expect((commitTitle() as HTMLInputElement).value).toBe('Title');

    answer = () => jsonResponse({ data: merged });
    fireEvent.click(confirm());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(opener());
    expect((commitTitle() as HTMLInputElement).value).toBe('Improve the widgets (#1)');
  });
});

describe('when GitHub refuses', () => {
  it('keeps the dialog open with the reason, never the token, and refreshes', async () => {
    stubGitHub(() =>
      jsonResponse({
        data: null,
        errors: [
          graphqlError(
            'UNPROCESSABLE',
            'Head branch was modified. Review and try the merge again. ghp_test',
          ),
        ],
      }),
    );
    const send = vi.spyOn(fakeChrome().runtime, 'sendMessage');
    show();
    fireEvent.click(opener());
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(within(dialog()).getByRole('alert').textContent).toBe(
        'Head branch was modified. Review and try the merge again. [redacted]',
      ),
    );
    expect(toasts.value).toEqual([]);
    // The head moved, so the panel's copy of the pull request is stale: ask for a fresh one.
    expect(send).toHaveBeenCalledWith(poll);
    expect(pendingActions.value).toEqual({});
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener().getAttribute('aria-busy')).toBeNull();
    // Opened again, the dialog starts without the earlier refusal.
    fireEvent.click(opener());
    expect(within(dialog()).queryByRole('alert')).toBeNull();
  });

  it('explains a merge that GitHub did not carry out', async () => {
    stubGitHub(() => jsonResponse({ data: { mergePullRequest: { pullRequest: null } } }));
    show();
    fireEvent.click(opener());
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(within(dialog()).getByRole('alert').textContent).toBe(
        'GitHub did not confirm the merge.',
      ),
    );
  });
});

describe('next to other actions', () => {
  it('is disabled while another action of the pull request runs, busy while it merges', () => {
    show();
    act(() => {
      pendingActions.value = { [pr.id]: 'Approve' };
    });
    expect((opener() as HTMLButtonElement).disabled).toBe(true);
    act(() => {
      pendingActions.value = { [pr.id]: 'Merge' };
    });
    expect((opener() as HTMLButtonElement).disabled).toBe(false);
    expect(opener().getAttribute('aria-busy')).toBe('true');
    act(() => {
      pendingActions.value = { PR_other_9: 'Approve' };
    });
    expect((opener() as HTMLButtonElement).disabled).toBe(false);
  });
});

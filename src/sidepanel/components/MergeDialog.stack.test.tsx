import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../../tests/fixtures/http';
import type { PullRequest, PullRequestDetail } from '../../lib/model';
import { stubStackMergeFetch } from '../../test/githubFetch';
import { buildAuth, buildDetail, buildPullRequest, buildSnapshotOf } from '../../test/panel';
import { pendingActions } from '../state/prActions';
import { detailKey, details } from '../state/prDetail';
import { auth, snapshot } from '../state/store';
import { MergeButton } from './MergeAction';
import { MergeDialog } from './MergeDialog';
import { toasts } from './ui/Toast';

const ready = { mergeStateStatus: 'clean', reviewDecision: 'approved' } as const;
const member = (position: number, overrides: Partial<PullRequest> = {}) =>
  buildPullRequest({
    number: 10 + position,
    title: `Part ${position}`,
    stack: { id: 'S7', number: 7, size: 3, position, base: 'main' },
    allowedMergeMethods: ['merge', 'squash', 'rebase'],
    ...ready,
    ...overrides,
  });

/** The top's detail as the card would have read it; `null` for one that failed to load. */
function withDetail(top: PullRequest, detail: Partial<PullRequestDetail> | null = {}) {
  details.value = {
    [top.id]: detail
      ? { key: detailKey(top), loading: false, detail: buildDetail(detail) }
      : { key: detailKey(top), loading: false, error: 'Boom' },
  };
}

const onClose = vi.fn();
function open(members: PullRequest[], size = 3) {
  const top = members.at(-1) as PullRequest;
  const view = render(
    <MergeDialog target={{ pr: top, stack: { members, open: size } }} onClose={onClose} />,
  );
  return {
    ...view,
    dialog: () => screen.getByRole('dialog'),
    rerender: (next: PullRequest[]) =>
      view.rerender(
        <MergeDialog
          target={{ pr: next.at(-1) as PullRequest, stack: { members: next, open: size } }}
          onClose={onClose}
        />,
      ),
  };
}

/** Heads GitHub reports (`ProwlStackHeads`) where they differ from the built ones. */
const onGitHub: Record<string, string> = {};
const stubMerge = (answer: () => Response) => stubStackMergeFetch(answer, onGitHub);
const body = ({ merges }: ReturnType<typeof stubMerge>) =>
  JSON.parse(String(merges().at(-1)?.[1].body));

describe('MergeDialog for a stack', () => {
  beforeEach(() => {
    auth.value = buildAuth();
  });
  afterEach(() => {
    toasts.value = [];
    pendingActions.value = {};
    details.value = {};
    auth.value = undefined;
    for (const id of Object.keys(onGitHub)) delete onGitHub[id];
    onClose.mockReset();
    vi.unstubAllGlobals();
  });

  it("merges now with a method the base branch's rules allow", async () => {
    const fetch = stubMerge(() => jsonResponse({ status: 'merged' }));
    const members = [member(1), member(2)];
    withDetail(members[1] as PullRequest, { allowedMergeMethods: ['squash', 'rebase'] });
    const { dialog } = open(members);
    const methods = within(dialog()).getByRole('combobox', { name: 'Merge method' });
    expect([...methods.querySelectorAll('option')].map((o) => o.value)).toEqual([
      'squash',
      'rebase',
    ]);
    fireEvent.change(methods, { target: { value: 'rebase' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Merge 2 pull requests' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(body(fetch)).toMatchObject({ merge_action: 'direct_merge', merge_method: 'rebase' });
    expect(toasts.value.at(-1)?.message).toBe('Merged acme/widgets#12');
  });

  it('adds the run to the merge queue when the base branch has one, with no method', async () => {
    const fetch = stubMerge(() => jsonResponse({ status: 'enqueued' }));
    const members = [member(1)];
    withDetail(members[0] as PullRequest, { mergeQueue: null });
    const { dialog } = open(members);
    expect(dialog().textContent).toContain('main merges through a merge queue');
    expect(within(dialog()).queryByRole('combobox')).toBeNull();
    fireEvent.click(
      within(dialog()).getByRole('button', { name: 'Add 1 pull request to the merge queue' }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(body(fetch)).toEqual({ sha: member(1).headSha, merge_action: 'merge_queue' });
  });

  it('waits for the base branch facts, and sends to GitHub when they cannot be read', async () => {
    const members = [member(1)];
    stubMerge(() => new Response(null, { status: 500 }));
    const view = open(members);
    expect(screen.getByRole('status').textContent).toBe('Checking how main merges…');
    expect(
      within(view.dialog()).getByRole('button', { name: 'Merge 1 pull request' }),
    ).toHaveProperty('disabled', true);
    view.unmount();
    // Opened again on a detail that failed, it tries once more, then sends to GitHub.
    withDetail(members[0] as PullRequest, null);
    const failed = open(members);
    await waitFor(() =>
      expect(within(failed.dialog()).getByRole('link', { name: 'Merge on GitHub' })).toBeTruthy(),
    );
    expect(
      within(failed.dialog()).getByRole('button', { name: 'Merge 1 pull request' }),
    ).toHaveProperty('disabled', true);
  });

  it('shows why GitHub refused in the dialog, which stays open until cancelled', async () => {
    stubMerge(() => jsonResponse({ status: 'failed', details: { message: 'Rule says no' } }));
    const members = [member(1)];
    withDetail(members[0] as PullRequest);
    const { dialog } = open(members);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Merge 1 pull request' }));
    await waitFor(() =>
      expect(within(dialog()).getByRole('alert').textContent).toBe('Rule says no'),
    );
    expect(toasts.value).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('cannot be dismissed while the merge is sent', async () => {
    const members = [member(1)];
    withDetail(members[0] as PullRequest);
    pendingActions.value = { [member(1).id]: 'Merge 1 pull request' };
    const { dialog } = open(members);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    // The close button says why it is off, and Esc does nothing either.
    const close = within(dialog()).getByRole('button', { name: 'Close (available once sent)' });
    expect(close).toHaveProperty('disabled', true);
    fireEvent.click(close);
    fireEvent(dialog(), new Event('cancel', { cancelable: true }));
    expect(onClose).not.toHaveBeenCalled();
    pendingActions.value = {};
    await waitFor(() =>
      expect(within(dialog()).getByRole('button', { name: 'Close' })).toHaveProperty(
        'disabled',
        false,
      ),
    );
  });

  it('refuses once when a lower head moved since it opened, then merges what it shows', async () => {
    const fetch = stubMerge(() => jsonResponse({ status: 'merged' }));
    const members = [member(1), member(2)];
    withDetail(members[1] as PullRequest);
    const view = open(members);
    view.rerender([member(1, { headSha: 'pushed' }), members[1] as PullRequest]);
    onGitHub[member(1).id] = 'pushed';
    const confirm = () =>
      within(view.dialog()).getByRole('button', { name: 'Merge 2 pull requests' });
    fireEvent.click(confirm());
    expect(within(view.dialog()).getByRole('alert').textContent).toContain('The stack changed');
    expect(fetch.fetch).not.toHaveBeenCalled();
    fireEvent.click(confirm());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(body(fetch)).toMatchObject({ sha: member(2).headSha });
  });

  it('says why when a poll closes it, and nothing when the user does', () => {
    const members = [member(1), member(2)];
    const top = members[1] as PullRequest;
    withDetail(top);
    const known = (...prs: PullRequest[]) => {
      snapshot.value = buildSnapshotOf({ mine: prs });
    };
    known(member(1, { headSha: 'pushed' }), top);
    open(members).unmount();
    known(...members);
    open(members).unmount();
    expect(toasts.value.map(({ message }) => message)).toEqual([
      expect.stringMatching(/^New commits on acme\/widgets#11/),
      'acme/widgets#12 changed meanwhile: check it, then merge again',
    ]);
    toasts.value = [];
    const view = open(members);
    fireEvent.click(within(view.dialog()).getByRole('button', { name: 'Cancel' }));
    view.unmount();
    expect(toasts.value).toEqual([]);
    snapshot.value = undefined;
  });

  it('refuses when GitHub has a lower head the list has not, then merges once the poll shows it', async () => {
    const fetch = stubMerge(() => jsonResponse({ status: 'merged' }));
    const members = [member(1), member(2)];
    withDetail(members[1] as PullRequest);
    onGitHub[member(1).id] = 'pushed';
    const view = open(members);
    const confirm = () =>
      within(view.dialog()).getByRole('button', { name: 'Merge 2 pull requests' });
    fireEvent.click(confirm());
    await waitFor(() =>
      expect(within(view.dialog()).getByRole('alert').textContent).toContain('The stack changed'),
    );
    expect(fetch.merges()).toEqual([]);
    // The poll the refusal asked for brings the new head in: no second refusal.
    view.rerender([member(1, { headSha: 'pushed' }), members[1] as PullRequest]);
    fireEvent.click(confirm());
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(fetch.merges()).toHaveLength(1);
  });
});

describe('MergeDialog once GitHub accepted a stack merge', () => {
  const members = [member(1), member(2)];
  const top = members[1] as PullRequest;
  /** GitHub accepts (202), then answers each follow-up read with `outcome`. */
  function accept(outcome: () => Response) {
    let put = true;
    stubMerge(() => {
      if (!put) return outcome();
      put = false;
      return jsonResponse({ status: 'pending', details: { uuid: 'u-1' } }, { status: 202 });
    });
    withDetail(top);
    render(
      <MergeButton target={{ pr: top, stack: { members, open: 3 } }}>Merge up to here</MergeButton>,
    );
    const opener = screen.getByRole('button', { name: 'Merge up to here' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Merge 2 pull requests' }));
    return opener;
  }
  const messages = () => toasts.value.map(({ message }) => message);
  const ACCEPTED = 'GitHub accepted the merge of acme/widgets#12; its outcome will show here';

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    auth.value = buildAuth();
  });
  afterEach(() => {
    vi.useRealTimers();
    toasts.value = [];
    pendingActions.value = {};
    details.value = {};
    auth.value = undefined;
    vi.unstubAllGlobals();
  });

  it('closes, gives focus back to its opener, and toasts how the merge ended', async () => {
    const opener = accept(() => jsonResponse({ status: 'merged' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
    expect(opener.getAttribute('aria-busy')).toBe('true');
    expect(messages()).toEqual([ACCEPTED]);
    await vi.advanceTimersByTimeAsync(2_000);
    await waitFor(() => expect(messages()).toEqual([ACCEPTED, 'Merged acme/widgets#12']));
    expect(opener.getAttribute('aria-busy')).toBeNull();
  });

  it('toasts a failure GitHub reports after accepting', async () => {
    accept(() => jsonResponse({ status: 'failed', details: { message: 'Rule says no' } }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await vi.advanceTimersByTimeAsync(2_000);
    await waitFor(() => expect(toasts.value.at(-1)?.tone).toBe('danger'));
    expect(messages().at(-1)).toBe('Merge 2 pull requests failed: Rule says no');
  });

  it('says nothing more once another account signed in', async () => {
    accept(() => jsonResponse({ status: 'merged' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    auth.value = buildAuth('hubot');
    await vi.advanceTimersByTimeAsync(2_000);
    await waitFor(() => expect(pendingActions.value).toEqual({}));
    expect(messages()).toEqual([ACCEPTED]);
  });
});

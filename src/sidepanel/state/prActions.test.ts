import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitHubError } from '../../lib/github/errors';
import { sameSignIn } from '../../lib/storage/session';
import { fakeChrome } from '../../test/chrome';
import { buildAuth, buildPullRequest } from '../../test/panel';
import { toasts } from '../components/ui/Toast';
import { pendingActions, prRef, runPrAction } from './prActions';
import { auth } from './store';

const pr = buildPullRequest({ number: 7 });

beforeEach(() => {
  auth.value = buildAuth();
});

afterEach(() => {
  auth.value = undefined;
  pendingActions.value = {};
  toasts.value = [];
  vi.restoreAllMocks();
});

describe('runPrAction', () => {
  it('reports a form error inline without duplicating a toast', async () => {
    const onError = vi.fn();
    expect(
      await runPrAction(
        pr,
        'Comment',
        'Commented',
        async () => {
          throw new GitHubError('forbidden', 'Permission denied');
        },
        onError,
      ),
    ).toBe(false);
    expect(onError).toHaveBeenCalledWith('Permission denied');
    expect(toasts.value).toEqual([]);
  });

  it.each([
    ['succeeds', () => Promise.resolve()],
    ['fails', () => Promise.reject(new GitHubError('forbidden', 'Permission denied'))],
  ])(
    'keeps what an action that %s says when auth is rewritten for the same sign-in',
    async (_, settle) => {
      const send = vi.spyOn(fakeChrome().runtime, 'sendMessage');
      let finish = () => {};
      const run = runPrAction(pr, 'Comment', 'Commented', () => {
        return new Promise<void>((resolve, reject) => {
          finish = () => settle().then(resolve, reject);
        });
      });
      // A copy read back from storage, with what GitHub said of the token since.
      auth.value = { ...buildAuth('OctoCat'), expiresAt: null };
      finish();
      await run;
      expect(toasts.value).toHaveLength(1);
      const outcome = await settle().then(
        () => true,
        () => false,
      );
      expect(send).toHaveBeenCalledTimes(outcome ? 1 : 0);
      // Signing in again, even as the same account, is another sign-in.
      auth.value = { ...buildAuth(), createdAt: '2026-10-07T08:00:00.000Z' };
      expect(sameSignIn(auth.value, buildAuth())).toBe(false);
    },
  );

  it.each([
    ['succeeds', () => Promise.resolve()],
    ['fails', () => Promise.reject(new GitHubError('forbidden', 'Permission denied'))],
  ])('drops what an action that %s says once another account is signed in', async (_, settle) => {
    const onError = vi.fn();
    const send = vi.spyOn(fakeChrome().runtime, 'sendMessage');
    let finish = () => {};
    const run = runPrAction(
      pr,
      'Comment',
      'Commented',
      () =>
        new Promise<void>((resolve, reject) => {
          finish = () => settle().then(resolve, reject);
        }),
      onError,
    );
    auth.value = buildAuth('hubot');
    finish();
    expect(await run).toBe(false);
    expect(toasts.value).toEqual([]);
    expect(onError).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(pendingActions.value).toEqual({});
  });

  it('names a pull request owner/name#number', () => {
    expect(prRef(pr)).toBe('acme/widgets#7');
  });

  it('runs with a client of the signed-in account, then reports and polls', async () => {
    const send = vi.spyOn(fakeChrome().runtime, 'sendMessage');
    const run = vi.fn(async () => {
      expect(pendingActions.value).toEqual({ [pr.id]: 'Merge' });
    });
    expect(await runPrAction(pr, 'Merge', 'Merged', run)).toBe(true);
    expect(run).toHaveBeenCalledOnce();
    expect(toasts.value.map(({ message, tone }) => [tone, message])).toEqual([
      ['success', 'Merged acme/widgets#7'],
    ]);
    expect(send).toHaveBeenCalledWith({ type: 'poll', reason: 'change' });
    expect(pendingActions.value).toEqual({});
  });

  it('keeps GitHub’s message and hides any other failure behind a generic one', async () => {
    const send = vi.spyOn(fakeChrome().runtime, 'sendMessage');
    expect(
      await runPrAction(pr, 'Merge', 'Merged', async () => {
        throw new GitHubError('validation', 'Base branch was modified');
      }),
    ).toBe(false);
    expect(
      await runPrAction(pr, 'Merge', 'Merged', async () => {
        throw new Error('ghp_test leaked');
      }),
    ).toBe(false);
    expect(toasts.value.map(({ message, tone }) => [tone, message])).toEqual([
      ['danger', 'Merge failed: Base branch was modified'],
      ['danger', 'Merge failed: Something went wrong.'],
    ]);
    expect(send).not.toHaveBeenCalled();
    expect(pendingActions.value).toEqual({});
  });

  it('runs one action per pull request at a time, but other pull requests in parallel', async () => {
    let finish = () => {};
    const slow = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const first = runPrAction(pr, 'Approve', 'Approved', slow);
    const again = vi.fn(async () => {});
    expect(await runPrAction(pr, 'Comment', 'Commented on', again)).toBe(false);
    expect(again).not.toHaveBeenCalled();

    const other = buildPullRequest({ number: 8 });
    expect(await runPrAction(other, 'Approve', 'Approved', again)).toBe(true);
    expect(pendingActions.value).toEqual({ [pr.id]: 'Approve' });

    finish();
    expect(await first).toBe(true);
    expect(pendingActions.value).toEqual({});
  });

  it('does nothing without a signed-in account', async () => {
    auth.value = undefined;
    const run = vi.fn(async () => {});
    expect(await runPrAction(pr, 'Approve', 'Approved', run)).toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(toasts.value).toEqual([]);
  });
});

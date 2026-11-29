import { describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../../tests/fixtures/http';
import { createGitHubClient, type FetchLike } from './client';
import { GitHubError } from './errors';
import { MERGE_ASYNC_VERSION, mergeStackUpTo, StackChangedError } from './stackMerge';

const top = {
  repo: { owner: 'acme', name: 'web', nameWithOwner: 'acme/web' },
  number: 2472,
  headSha: 'abc',
};
/** The run the user confirmed: one member below the top. */
const RUN = [
  { id: 'PR_1', headSha: 'low' },
  { id: 'PR_2', headSha: 'abc' },
];
const PATH = 'https://api.github.com/repos/acme/web/pulls/2472/merge-async';
const GRAPHQL = 'https://api.github.com/graphql';
/** GitHub's answer to `ProwlStackHeads`: the heads of RUN unless overridden. */
const headsResponse = (heads: Record<string, string | null> = {}) =>
  jsonResponse({
    data: {
      nodes: RUN.map(({ id, headSha }) => {
        const head = id in heads ? heads[id] : headSha;
        return head === null ? null : { id, headRefOid: head };
      }),
    },
  });

/** `answers` reply to the REST calls in turn; `heads` to the heads read. */
function setup(...answers: Response[]) {
  let heads = () => headsResponse();
  const fetch = vi.fn<FetchLike>(async (url) =>
    url === GRAPHQL ? heads() : (answers.shift() ?? jsonResponse({}, { status: 500 })),
  );
  const client = createGitHubClient({ token: 't', apiUrl: 'https://api.github.com', fetch });
  const rest = () => fetch.mock.calls.filter(([url]) => url !== GRAPHQL);
  const sent = () =>
    rest().map(([url, init]) => [
      init.method,
      String(url),
      init.body && JSON.parse(String(init.body)),
    ]);
  const versions = () =>
    rest().map(([, init]) => new Headers(init.headers).get('x-github-api-version'));
  const answerHeads = (next: () => Response) => {
    heads = next;
  };
  return { client, fetch, sent, versions, answerHeads };
}
const wait = async () => {};

describe('mergeStackUpTo', () => {
  it('merges up to the pull request, pinned to its head, and follows the operation', async () => {
    const { client, sent } = setup(
      jsonResponse({ status: 'pending', details: { uuid: 'u-1' } }, { status: 202 }),
      jsonResponse({ status: 'pending', details: { uuid: 'u-1' } }),
      jsonResponse({ status: 'merged' }),
    );
    await expect(
      mergeStackUpTo(client, top, RUN, { method: 'squash', queue: false }, wait),
    ).resolves.toBe('merged');
    expect(sent()).toEqual([
      ['PUT', PATH, { sha: 'abc', merge_action: 'direct_merge', merge_method: 'squash' }],
      ['GET', `${PATH}/u-1`, undefined],
      ['GET', `${PATH}/u-1`, undefined],
    ]);
  });

  it('says when GitHub accepted the request, before following it, and only then', async () => {
    const order: string[] = [];
    const onAccepted = () => order.push('accepted');
    const { client, fetch } = setup(
      jsonResponse({ status: 'pending', details: { uuid: 'u-1' } }, { status: 202 }),
      jsonResponse({ status: 'merged' }),
    );
    fetch.mockImplementationOnce(async () => {
      order.push('heads');
      return headsResponse();
    });
    const follow = async () => {
      order.push('wait');
    };
    await mergeStackUpTo(client, top, RUN, { method: 'merge', queue: false, onAccepted }, follow);
    expect(order).toEqual(['heads', 'accepted', 'wait']);
    // Done at once (200), refused, or moved: nothing was accepted to follow.
    const done = setup(jsonResponse({ status: 'merged' }));
    const refused = setup(jsonResponse({ message: 'Protected branch' }, { status: 422 }));
    const moved = setup();
    moved.answerHeads(() => headsResponse({ PR_1: 'new' }));
    const silent = vi.fn();
    const options = { method: 'merge', queue: false, onAccepted: silent } as const;
    await mergeStackUpTo(done.client, top, RUN, options, wait);
    await expect(mergeStackUpTo(refused.client, top, RUN, options, wait)).rejects.toThrow();
    await expect(mergeStackUpTo(moved.client, top, RUN, options, wait)).rejects.toThrow(
      StackChangedError,
    );
    expect(silent).not.toHaveBeenCalled();
  });

  it('asks both endpoints for the API version that documents them', async () => {
    const { client, versions } = setup(
      jsonResponse({ status: 'pending', details: { uuid: 'u-1' } }, { status: 202 }),
      jsonResponse({ status: 'merged' }),
    );
    await mergeStackUpTo(client, top, RUN, { method: 'merge', queue: false }, wait);
    expect(versions()).toEqual([MERGE_ASYNC_VERSION, MERGE_ASYNC_VERSION]);
    expect(MERGE_ASYNC_VERSION).toBe('2026-03-10');
  });

  it('follows the merge already pending (409) instead of failing', async () => {
    const { client, sent } = setup(
      jsonResponse(
        { message: 'A merge request is already pending', details: { uuid: 'u-9' } },
        { status: 409 },
      ),
      jsonResponse({ status: 'enqueued', details: { message: 'Added to the queue' } }),
    );
    await expect(
      mergeStackUpTo(client, top, RUN, { method: 'merge', queue: true }, wait),
    ).resolves.toBe('enqueued');
    expect(sent()[1]).toEqual(['GET', `${PATH}/u-9`, undefined]);
    const nameless = setup(jsonResponse({ message: 'Already pending' }, { status: 409 }));
    await expect(
      mergeStackUpTo(nameless.client, top, RUN, { method: 'merge', queue: false }, wait),
    ).rejects.toThrow('Already pending');
  });

  it('reports a pull request already merged (200) without following anything', async () => {
    const { client, sent } = setup(jsonResponse({ status: 'merged', details: { message: 'ok' } }));
    await expect(
      mergeStackUpTo(client, top, RUN, { method: 'merge', queue: false }, wait),
    ).resolves.toBe('merged');
    expect(sent()).toHaveLength(1);
  });

  it('queues without a method, and reports a stack already queued', async () => {
    const { client, sent } = setup(jsonResponse({ status: 'enqueued' }));
    await expect(
      mergeStackUpTo(client, top, RUN, { method: 'merge', queue: true }, wait),
    ).resolves.toBe('enqueued');
    expect(sent()[0]?.[2]).toEqual({ sha: 'abc', merge_action: 'merge_queue' });
  });

  it("throws GitHub's reason when the merge fails, and gives up waiting after a minute", async () => {
    const failed = setup(
      jsonResponse({ status: 'pending', details: { uuid: 'u' } }, { status: 202 }),
      jsonResponse({
        status: 'failed',
        details: { message: 'Required status check "test" failed' },
      }),
    );
    await expect(
      mergeStackUpTo(failed.client, top, RUN, { method: 'merge', queue: false }, wait),
    ).rejects.toThrow('Required status check "test" failed');
    const pending = jsonResponse({ status: 'pending', details: { uuid: 'u' } });
    const slow = setup(...Array.from({ length: 40 }, () => pending.clone()));
    await expect(
      mergeStackUpTo(slow.client, top, RUN, { method: 'merge', queue: false }, wait),
    ).resolves.toBe('pending');
    await expect(
      mergeStackUpTo(
        setup(jsonResponse({})).client,
        top,
        RUN,
        { method: 'merge', queue: false },
        wait,
      ),
    ).rejects.toBeInstanceOf(GitHubError);
  });

  it("reads every listed head first, and sends nothing when one moved since the user's list", async () => {
    const { client, fetch, sent, answerHeads } = setup(jsonResponse({ status: 'merged' }));
    answerHeads(() => headsResponse({ PR_1: 'pushed' }));
    const refused = mergeStackUpTo(client, top, RUN, { method: 'merge', queue: false }, wait);
    await expect(refused).rejects.toBeInstanceOf(StackChangedError);
    await expect(refused).rejects.toMatchObject({
      kind: 'validation',
      message:
        'The stack changed since this opened. Check the pull requests above, then confirm again.',
      heads: { PR_1: 'pushed', PR_2: 'abc' },
    });
    expect(sent()).toEqual([]);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1].body))).toMatchObject({
      query: expect.stringContaining('query ProwlStackHeads'),
      variables: { ids: ['PR_1', 'PR_2'] },
    });
    // A member GitHub no longer resolves (a hole in partial data) moved too.
    answerHeads(() =>
      jsonResponse({
        data: { nodes: [null, { id: 'PR_2', headRefOid: 'abc' }] },
        errors: [{ type: 'NOT_FOUND', message: 'gone', path: ['nodes', 0] }],
      }),
    );
    await expect(
      mergeStackUpTo(client, top, RUN, { method: 'merge', queue: false }, wait),
    ).rejects.toMatchObject({ heads: { PR_1: null } });
    // An answer without nodes is no confirmation.
    answerHeads(() => jsonResponse({ data: {} }));
    await expect(
      mergeStackUpTo(client, top, RUN, { method: 'merge', queue: false }, wait),
    ).rejects.toMatchObject({ kind: 'server' });
    expect(sent()).toEqual([]);
  });

  it('encodes the owner and the name in the path', async () => {
    const { client, sent } = setup(jsonResponse({ status: 'merged' }));
    const odd = { ...top, repo: { owner: 'a b', name: 'c?d', nameWithOwner: 'a b/c?d' } };
    await mergeStackUpTo(client, odd, RUN, { method: 'merge', queue: false }, wait);
    expect(sent()[0]?.[1]).toBe('https://api.github.com/repos/a%20b/c%3Fd/pulls/2472/merge-async');
  });
});

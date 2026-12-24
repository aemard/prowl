import { describe, expect, it, vi } from 'vitest';
import { jsonResponse } from '../../../tests/fixtures/http';
import { stackHeadsResponse } from '../../../tests/fixtures/stacks';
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
const HEADS: Record<string, string> = { PR_1: 'low', PR_2: 'abc', PR_3: 'up', PR_9: 'new' };
/** GitHub's stack, bottom to top: `[id, state]` per position. */
const stackOf = (...entries: [string, string][]) =>
  entries.map(([id, state], at) => ({
    id,
    headRefOid: HEADS[id] ?? '',
    state,
    stackEntry: { position: at + 1, stack: { id: 'PRS_1', number: 1, size: 3, baseRefName: 'm' } },
  }));
/** RUN at positions 1 and 2, and an open pull request above the top. */
const STACK = stackOf(['PR_1', 'OPEN'], ['PR_2', 'OPEN'], ['PR_3', 'OPEN']);
/** GitHub's answer to `ProwlStackHeads` for RUN over `stack`, with `heads` overriding heads. */
const headsResponse = (heads: Record<string, string> = {}, stack = STACK) =>
  jsonResponse({
    data: stackHeadsResponse(
      RUN.map(({ id }) => id),
      'PR_2',
      stack.map((node) => ({ ...node, headRefOid: heads[node.id] ?? node.headRefOid })),
    ),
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

  it('keeps following when a status read fails: GitHub is still merging', async () => {
    const accepted = () =>
      jsonResponse({ status: 'pending', details: { uuid: 'u' } }, { status: 202 });
    const bad = () => jsonResponse({ message: 'Bad gateway' }, { status: 502 });
    const options = { method: 'merge', queue: false } as const;
    const blip = setup(accepted(), bad(), jsonResponse({ status: 'merged' }));
    await expect(mergeStackUpTo(blip.client, top, RUN, options, wait)).resolves.toBe('merged');
    const limited = setup(accepted(), jsonResponse({ message: 'Slow down' }, { status: 429 }));
    await expect(mergeStackUpTo(limited.client, top, RUN, options, wait)).resolves.toBe('pending');
    // Down for good: Prowl cannot tell how it ended, which is not "failed".
    const down = setup(accepted(), ...Array.from({ length: 40 }, bad));
    await expect(mergeStackUpTo(down.client, top, RUN, options, wait)).resolves.toBe('pending');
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
      variables: { ids: ['PR_1', 'PR_2'], top: 'PR_2' },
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

  it('sends nothing unless the open pull requests up to the top are the run, in order', async () => {
    const { client, sent, answerHeads } = setup(jsonResponse({ status: 'merged' }));
    const merge = () => mergeStackUpTo(client, top, RUN, { method: 'merge', queue: false }, wait);
    const refusals = [
      // Opened or reopened below the top since the user's list: GitHub would merge it too.
      stackOf(['PR_9', 'OPEN'], ['PR_1', 'OPEN'], ['PR_2', 'OPEN']),
      stackOf(['PR_1', 'OPEN'], ['PR_9', 'OPEN'], ['PR_2', 'OPEN']),
      // The members swapped places.
      stackOf(['PR_2', 'OPEN'], ['PR_1', 'OPEN']),
    ];
    for (const stack of refusals) {
      answerHeads(() => headsResponse({}, stack));
      await expect(merge()).rejects.toBeInstanceOf(StackChangedError);
    }
    // An entry the token cannot see (no pull request) counts as open; a stack GitHub did not
    // list in full, or no stack entry at all, confirms nothing.
    const data = stackHeadsResponse(['PR_1', 'PR_2'], 'PR_2', STACK);
    const entries = data.top?.stackEntry.stack.entries;
    const withEntries = (more: object) => ({
      stackEntry: { position: 2, stack: { entries: { ...entries, ...more } } },
    });
    const hidden = { position: 1, pullRequest: null };
    const tops = [
      withEntries({ totalCount: 4, nodes: [hidden, ...(entries?.nodes ?? [])] }),
      withEntries({ totalCount: 4 }),
      null,
      { stackEntry: null },
    ];
    for (const top of tops) {
      answerHeads(() => jsonResponse({ data: { ...data, top } }));
      await expect(merge()).rejects.toBeInstanceOf(StackChangedError);
    }
    expect(sent()).toEqual([]);
    // One merged or closed below the run no longer merges with it; those above never do.
    answerHeads(() =>
      headsResponse({}, stackOf(['PR_8', 'MERGED'], ['PR_1', 'OPEN'], ['PR_2', 'OPEN'])),
    );
    await expect(merge()).resolves.toBe('merged');
  });

  it('encodes the owner and the name in the path', async () => {
    const { client, sent } = setup(jsonResponse({ status: 'merged' }));
    const odd = { ...top, repo: { owner: 'a b', name: 'c?d', nameWithOwner: 'a b/c?d' } };
    await mergeStackUpTo(client, odd, RUN, { method: 'merge', queue: false }, wait);
    expect(sent()[0]?.[1]).toBe('https://api.github.com/repos/a%20b/c%3Fd/pulls/2472/merge-async');
  });
});

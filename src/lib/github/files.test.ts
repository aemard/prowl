import { describe, expect, it, vi } from 'vitest';
import { changedFiles, DIFF_SHA, viewedResponse } from '../../../tests/fixtures/files';
import { jsonResponse } from '../../../tests/fixtures/http';
import { buildPullRequest } from '../../test/panel';
import { createGitHubClient } from './client';
import { commentOnLine, fetchChanges, fetchViewed, markViewed, parsePatch } from './files';

const pr = buildPullRequest();
const clientFor = (body: unknown) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => jsonResponse(body));
  return { fetch, client: createGitHubClient({ token: 't', apiUrl: 'https://api.test', fetch }) };
};

describe('parsePatch', () => {
  it('numbers each line on the sides it is on, across hunks', () => {
    const patch =
      '@@ -1,2 +1,2 @@\n-a\n+b\n c\n\\ No newline at end of file\n@@ -9 +9,2 @@ fn()\n x\n+';
    expect(parsePatch(patch)).toEqual([
      { kind: 'hunk', text: '' },
      { kind: 'del', before: 1, text: 'a' },
      { kind: 'add', after: 1, text: 'b' },
      { kind: 'same', before: 2, after: 2, text: 'c' },
      { kind: 'hunk', text: 'fn()' },
      { kind: 'same', before: 9, after: 9, text: 'x' },
      { kind: 'add', after: 10, text: '' },
    ]);
  });

  it('has no row for a file without a text diff', () => {
    expect(parsePatch('')).toEqual([]);
  });
});

describe('fetchChanges', () => {
  it('reads the files, and the commit GitHub compared', async () => {
    const { client, fetch } = clientFor(changedFiles());
    const changes = await fetchChanges(client, pr);
    expect(fetch.mock.calls[0]?.[0]).toBe(
      `https://api.test/repos/acme/widgets/pulls/${pr.number}/files?per_page=100&page=1`,
    );
    expect(changes).toMatchObject({ complete: true, sha: DIFF_SHA });
    expect(changes.files.map(({ path, rows }) => [path, rows.length > 0])).toEqual([
      ['src/checkout/session.ts', true],
      ['src/checkout/reducers.ts', true],
      ['docs/checkout.png', false],
    ]);
  });

  it('takes the commit from a file still there: a removed one links to the base', async () => {
    const removed = {
      ...changedFiles()[0],
      filename: '.a/gone.ts',
      status: 'removed',
      contents_url: `https://api.github.com/x?ref=${'b'.repeat(40)}`,
    };
    const { client } = clientFor([removed, ...changedFiles()]);
    expect((await fetchChanges(client, pr)).sha).toBe(DIFF_SHA);
    expect((await fetchChanges(clientFor([removed]).client, pr)).sha).toBe(pr.headSha);
  });

  it('reads every page, says when there are more than a thousand files, falls back to the known head, and refuses anything else', async () => {
    const many = Array.from({ length: 100 }, (_, n) => ({
      filename: `f${n}`,
      additions: 0,
      deletions: 0,
    }));
    const { client, fetch } = clientFor(many);
    const changes = await fetchChanges(client, pr);
    expect(changes).toMatchObject({ complete: false, sha: pr.headSha });
    expect(changes.files).toHaveLength(1000);
    expect(fetch.mock.lastCall?.[0]).toMatch(/&page=10$/);
    await expect(fetchChanges(clientFor({}).client, pr)).rejects.toThrow(/no data/i);
  });
});

describe('viewed files', () => {
  it('reads the files marked as viewed, page by page', async () => {
    const { client, fetch } = clientFor({});
    fetch.mockImplementationOnce(async () =>
      jsonResponse({ data: viewedResponse(['a.ts'], 'next') }),
    );
    const last = viewedResponse(['b.ts']);
    last.node.files.nodes.push({ path: 'c.ts', viewerViewedState: 'DISMISSED' });
    fetch.mockImplementationOnce(async () => jsonResponse({ data: last }));
    expect([...(await fetchViewed(client, 'PR_1'))]).toEqual(['a.ts', 'b.ts']);
  });

  it('marks a file, and takes the mark back', async () => {
    const { client, fetch } = clientFor({ data: {} });
    await markViewed(client, 'PR_1', 'a.ts', true);
    await markViewed(client, 'PR_1', 'a.ts', false);
    const sent = fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
    expect(sent[0]).toMatchObject({ variables: { id: 'PR_1', path: 'a.ts' } });
    expect(sent.map(({ query }) => /mutation (\w+)/.exec(query)?.[1])).toEqual([
      'ProwlMarkViewed',
      'ProwlUnmarkViewed',
    ]);
  });
});

describe('commentOnLine', () => {
  const at = { path: 'a.ts', side: 'LEFT', line: 3 } as const;

  it('posts the trimmed comment on the commit that was read', async () => {
    const { client, fetch } = clientFor({ id: 5 });
    await commentOnLine(client, pr, DIFF_SHA, at, ' Why? ');
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toMatch(/\/pulls\/\d+\/comments$/);
    expect(JSON.parse(String(init?.body))).toEqual({
      path: 'a.ts',
      side: 'LEFT',
      line: 3,
      commit_id: DIFF_SHA,
      body: 'Why?',
    });
  });

  it('takes in several lines', async () => {
    const { client, fetch } = clientFor({ id: 5 });
    await commentOnLine(client, pr, DIFF_SHA, { ...at, startLine: 1, startSide: 'LEFT' }, 'Why?');
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1].body))).toMatchObject({
      line: 3,
      start_line: 1,
      start_side: 'LEFT',
    });
  });

  it('fails on an empty comment, and when GitHub does not confirm', async () => {
    await expect(commentOnLine(clientFor({}).client, pr, DIFF_SHA, at, ' ')).rejects.toThrow(
      /message/,
    );
    await expect(commentOnLine(clientFor({}).client, pr, DIFF_SHA, at, 'x')).rejects.toThrow(
      /confirm/,
    );
  });
});

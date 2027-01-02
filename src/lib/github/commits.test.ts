import { describe, expect, it, vi } from 'vitest';
import { changedFiles, commitsResponse } from '../../../tests/fixtures/files';
import { buildPullRequest } from '../../test/panel';
import type { GitHubClient } from './client';
import { fetchCommits, fetchPart } from './commits';

const client = (answer: unknown) => {
  const ask = vi.fn(async () => answer);
  return { ask, api: { graphql: ask, rest: ask } as unknown as GitHubClient };
};

describe('fetchCommits', () => {
  it('lists the commits, oldest first, and the one last reviewed', async () => {
    const { commits, reviewed } = await fetchCommits(client(commitsResponse()).api, 'x');
    expect(commits.map(({ title }) => title)).toEqual([
      'Read totals from the API',
      'Remove the cart reducers',
      'Create the session once',
    ]);
    expect(reviewed).toBe(commits[0]?.sha);
  });

  it('has nothing to offer when GitHub gives nothing', async () => {
    expect(await fetchCommits(client({ node: null }).api, 'x')).toEqual({ commits: [] });
  });
});

describe('fetchPart', () => {
  it('reads the files of one commit, with what happened to them', async () => {
    const { ask, api } = client({ files: changedFiles() });
    const { files, complete } = await fetchPart(api, buildPullRequest(), 'commits/abc');
    expect(ask).toHaveBeenCalledWith('GET', expect.stringMatching(/^\/repos\/.+\/commits\/abc$/));
    expect(files.map(({ status }) => status)).toEqual([undefined, undefined, 'renamed']);
    expect(complete).toBe(true);
  });

  it('says when GitHub stops at 300 files', async () => {
    const files = Array.from({ length: 300 }, () => changedFiles()[0]);
    const part = await fetchPart(client({ files }).api, buildPullRequest(), 'compare/a...b');
    expect(part.complete).toBe(false);
  });
});

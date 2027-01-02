import { describe, expect, it, vi } from 'vitest';
import { discussionResponse } from '../../../tests/fixtures/discussion';
import { jsonResponse } from '../../../tests/fixtures/http';
import { createGitHubClient } from './client';
import { fetchDiscussion } from './discussion';

const clientFor = (data: unknown) =>
  createGitHubClient({
    token: 't',
    apiUrl: 'https://api.test',
    fetch: vi.fn(async () => jsonResponse({ data })),
  });

describe('fetchDiscussion', () => {
  it('puts comments and review messages in order, without the reviews that say nothing', async () => {
    const read = await fetchDiscussion(clientFor(discussionResponse()), 'PR_1');
    expect(read.description).toContain('payment session API');
    expect(read.messages.map(({ author }) => author)).toEqual(['bob', 'alice', 'octocat']);
    expect(read.messages.some(({ isBot }) => isBot)).toBe(false);
    expect(read.complete).toBe(true);
  });

  it('says when GitHub has more, and names a deleted account', async () => {
    const node = { author: null, bodyHTML: '<p>Hi</p>', createdAt: '2026-10-05', url: 'u' };
    const comments = { totalCount: 51, nodes: [node] };
    const read = await fetchDiscussion(clientFor(discussionResponse({ comments })), 'PR_1');
    expect(read.complete).toBe(false);
    expect(read.messages[0]?.author).toBe('ghost');
  });

  it('tells a bot from a person', async () => {
    const author = { __typename: 'Bot', login: 'codecov' };
    const node = { author, bodyHTML: '<p>90%</p>', createdAt: '2026-10-05', url: 'u' };
    const comments = { totalCount: 1, nodes: [node] };
    const read = await fetchDiscussion(clientFor(discussionResponse({ comments })), 'PR_1');
    expect(read.messages[0]).toMatchObject({ author: 'codecov', isBot: true });
  });

  it('fails on a pull request that is gone', async () => {
    await expect(fetchDiscussion(clientFor({ node: null }), 'PR_1')).rejects.toThrow(/available/);
  });
});

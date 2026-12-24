import { describe, expect, it } from 'vitest';
import { headCommit, prNode, reviewNode, searchResponse } from '../../../tests/fixtures/github';
import { jsonResponse } from '../../../tests/fixtures/http';
import { fetchPullRequests } from './fetchPullRequests';
import { bySearch, mapped, section, settings, setup } from './fetchPullRequests.test-support';

const REVIEWED = '2026-10-05T10:00:00Z';
const HEAD = 'a'.repeat(40);
/** hubot's PR the viewer reviewed at commit `oid`; its head was committed before that review. */
const reviewed = (number: number, state: string, oid: string | null) =>
  prNode({
    number,
    author: { __typename: 'User', login: 'hubot', avatarUrl: '' },
    headRefOid: HEAD,
    commits: headCommit({ SUCCESS: 1 }, {}, '2026-10-04T10:00:00Z'),
    latestReviews: {
      nodes: [{ ...reviewNode('octocat', state, REVIEWED), commit: oid === null ? null : { oid } }],
    },
  });
const OLD = 'c'.repeat(40);
const again = reviewed(1, 'CHANGES_REQUESTED', OLD);
const waiting = reviewed(2, 'CHANGES_REQUESTED', HEAD);
const commented = reviewed(3, 'COMMENTED', OLD);
const unknown = reviewed(5, 'CHANGES_REQUESTED', null);
const asked = prNode({ number: 4 });

const options = settings({ sections: [section('review_requested')], repoExclude: ['acme/old'] });
const run = (client: Parameters<typeof fetchPullRequests>[0], previous = null as never) =>
  fetchPullRequests(client, options, { previous, viewerLogin: 'octocat' });

describe('reviews to do again', () => {
  it('joins the PRs pushed to after the viewer asked for changes, though nobody asked again', async () => {
    const { client, queries } = setup({
      ProwlSearch: bySearch({
        'user-review-requested:@me': [asked],
        'reviewed-by:@me': [waiting, again, commented, unknown],
      }),
    });
    const result = await run(client);
    expect(result.sections.review_requested).toEqual([asked.id, again.id]);
    expect(Object.keys(result.pullRequests)).toEqual([asked.id, again.id]);
    expect(queries()[1]?.query).toBe(
      'is:pr is:open reviewed-by:@me -author:@me -review:approved archived:false -repo:acme/old sort:updated-desc',
    );
  });

  it('lists a PR asked again once', async () => {
    const { client } = setup({ ProwlSearch: bySearch({ '@me': [again] }) });
    expect((await run(client)).sections.review_requested).toEqual([again.id]);
  });

  it('keeps the requests and the cached PRs when that search fails', async () => {
    const { client } = setup({
      ProwlSearch: (variables) =>
        String(variables.query).includes('reviewed-by')
          ? jsonResponse({ message: 'Validation Failed' }, { status: 422 })
          : searchResponse([asked], variables),
    });
    const previous = {
      pullRequests: { [again.id]: mapped(again) },
      sections: { review_requested: [again.id] },
    };
    const result = await run(client, previous as never);
    expect(result.sections.review_requested).toEqual([asked.id, again.id]);
    expect(result.sectionErrors.review_requested).toBe('Validation Failed');
    expect(result.sectionCoverage?.review_requested).toMatchObject({ partial: true, stale: true });
  });

  it('fails the poll when the connection does', async () => {
    const { client } = setup({
      ProwlSearch: (variables) =>
        String(variables.query).includes('reviewed-by')
          ? new TypeError('offline')
          : searchResponse([asked], variables),
    });
    await expect(run(client)).rejects.toMatchObject({ kind: 'network' });
  });
});

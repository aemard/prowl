import { act, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prNode, searchNode, searchResponse } from '../../../tests/fixtures/github';
import { jsonResponse } from '../../../tests/fixtures/http';
import { buildAuth, buildSnapshotOf } from '../../test/panel';
import { foldedGroups, searchOpen } from '../state/listContext';
import { found } from '../state/searchGitHub';
import { auth, prLocal, snapshot } from '../state/store';
import { ListView } from './List';
import { cardTitles, NOW, pr, repo, search, withSections } from './List.test-support';
import './SearchResults';

const web = pr(1, { repo: repo('acme/web'), updatedAt: '2026-10-05T00:00:00.000Z' });
const hidden = pr(2, { repo: repo('acme/web'), updatedAt: '2026-10-04T00:00:00.000Z' });
const review = pr(3, { repo: repo('acme/api'), updatedAt: '2026-10-06T00:00:00.000Z' });
const idle = pr(4, { repo: repo('acme/api'), updatedAt: '2026-08-01T00:00:00.000Z' });

/** Answers GitHub's search with `nodes`, or `response`; gives the queries it got. */
function github(nodes: ReturnType<typeof prNode>[] = [], response?: () => Response) {
  const queries: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      queries.push(JSON.parse(String(init.body)).variables.query);
      return response?.() ?? jsonResponse({ data: searchResponse(nodes.map(searchNode)) });
    }),
  );
  return queries;
}
const status = (text: string) =>
  waitFor(() => expect(screen.getByRole('status').textContent).toBe(text), { timeout: 3000 });

beforeEach(() => {
  // Only the clock is fixed: typing pauses and answers take real time.
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  auth.value = buildAuth();
  found.value = undefined;
  withSections(['authored', 'review_requested'], { groupByRepo: true });
  snapshot.value = buildSnapshotOf({
    authored: [web, hidden],
    review_requested: [review, idle, web],
    assigned: [pr(5)],
  });
  prLocal.value = {
    snoozed: { [hidden.id]: new Date(NOW + 60_000).toISOString() },
    muted: {},
    seen: {},
  };
  foldedGroups.value = ['authored\nacme/web'];
});
afterEach(() => {
  auth.value = undefined;
});

it('finds a match in every section at once, folded, inactive or hidden', async () => {
  github();
  render(<ListView />);
  expect(cardTitles()).toEqual([]);
  search('number');
  // Before GitHub answers: one flat list in the list's order, each once, nothing of a section off.
  await status('Searching GitHub…');
  expect(cardTitles()).toEqual(['PR number 3', 'PR number 1', 'PR number 2', 'PR number 4']);
  expect(screen.getAllByRole('list', { name: 'Search results' })).toHaveLength(1);
  expect(screen.getByTitle(/^Hidden until /)).toBeTruthy();
  expect(screen.queryByRole('tablist')).toBeNull();
  await status('4 pull requests');

  // Nothing to look for: what can be typed, not the list.
  search('  ');
  expect(screen.getByText(/such as is:closed/)).toBeTruthy();
  expect(cardTitles()).toEqual([]);
  act(() => {
    searchOpen.value = false;
  });
  expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Mine1');
  expect(cardTitles()).toEqual([]);
});

it('adds what GitHub finds, closed ones included, once the typing pauses', async () => {
  const queries = github([
    prNode({ id: web.id, number: 1, title: 'The same one' }),
    prNode({ number: 90, title: 'Old number', state: 'MERGED' }),
    prNode({ number: 91, title: 'Dropped number', state: 'CLOSED' }),
  ]);
  render(<ListView />);
  search('num');
  search('number 1');
  await status('3 pull requests');
  expect(queries).toEqual(['is:pr number 1 involves:@me sort:updated-desc']);
  expect(cardTitles()).toEqual(['PR number 1', 'Old number', 'Dropped number']);
  expect(screen.getByText('Merged')).toBeTruthy();
  expect(screen.getByText('Closed')).toBeTruthy();
  // One Prowl does not follow has nothing new to say, and nothing to hide or mute.
  expect(document.querySelectorAll('[data-unseen]')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'More actions for Old number' }));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Copy link',
    'Copy branch name',
  ]);
});

it("leaves GitHub's qualifiers to GitHub", async () => {
  const queries = github([
    prNode({ id: web.id, number: 1, title: 'As GitHub has it' }),
    prNode({ id: review.id, number: 3, title: 'Merged since', state: 'MERGED' }),
  ]);
  render(<ListView />);
  search('is:pr number');
  await status('2 pull requests');
  expect(queries).toHaveLength(1);
  // The loaded copy while it is as current; GitHub's once it ended.
  expect(cardTitles()).toEqual(['PR number 1', 'Merged since']);
});

it('offers the same search on GitHub when nothing matches', async () => {
  github();
  render(<ListView />);
  search(' rate & limit ');
  expect(
    await screen.findByRole('heading', { name: 'No matches' }, { timeout: 3000 }),
  ).toBeTruthy();
  expect(screen.getByText('Nothing matches “rate & limit”.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Search on GitHub' }).getAttribute('href')).toBe(
    'https://github.com/search?type=pullrequests&q=rate%20%26%20limit',
  );
});

it('says why GitHub did not answer, and keeps the loaded matches', async () => {
  github([], () => jsonResponse({ message: 'Bad credentials' }, { status: 401 }));
  render(<ListView />);
  search('number 1');
  const alert = await screen.findByRole('alert', {}, { timeout: 3000 });
  expect(alert.textContent).toBe('Bad credentials');
  expect(cardTitles()).toEqual(['PR number 1']);
  expect(screen.queryByRole('heading', { name: 'No matches' })).toBeNull();
});

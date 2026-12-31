import { act, fireEvent, render, screen } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { buildSnapshotOf } from '../../test/panel';
import { prLocal, snapshot } from '../state/store';
import { filterQuery, foldedGroups, ListView } from './List';
import { cardTitles, NOW, pr, repo, withSections } from './List.test-support';

const filterBy = (query: string) =>
  act(() => {
    filterQuery.value = query;
  });
const expanded = (name: RegExp) =>
  screen.getByRole('button', { name }).getAttribute('aria-expanded');

const web = pr(1, { repo: repo('acme/web') });
const api = pr(2, { repo: repo('acme/api') });

it('opens a folded repository on its matches, and folds it back afterwards', () => {
  withSections(['authored'], { groupByRepo: true });
  snapshot.value = buildSnapshotOf({ authored: [web, api] });
  foldedGroups.value = ['authored\nacme/web'];
  render(<ListView />);
  expect(cardTitles()).toEqual(['PR number 2']);
  filterBy('#1');
  expect(cardTitles()).toEqual(['PR number 1']);
  // Folding it while filtering lasts as long as the filter text.
  fireEvent.click(screen.getByRole('button', { name: /^acme\/web/ }));
  expect(cardTitles()).toEqual([]);
  filterBy('number');
  expect(cardTitles()).toHaveLength(2);
  filterBy('');
  expect(expanded(/^acme\/web/)).toBe('false');
  expect(expanded(/^acme\/api/)).toBe('true');
});

it('opens the hidden pull requests on a match, and closes them afterwards', () => {
  snapshot.value = buildSnapshotOf({ authored: [web, api] });
  prLocal.value = {
    snoozed: { [web.id]: new Date(NOW + 60_000).toISOString() },
    muted: {},
    seen: {},
  };
  render(<ListView />);
  filterBy('#1');
  expect(expanded(/^Hidden/)).toBe('true');
  expect(cardTitles()).toEqual(['PR number 1']);
  filterBy('');
  expect(expanded(/^Hidden/)).toBe('false');
});

it('counts and offers the matches of other sections, those set aside included', () => {
  withSections(['authored', 'review_requested', 'mentioned']);
  const idle = pr(3, { updatedAt: new Date(NOW - 40 * 86_400_000).toISOString() });
  snapshot.value = buildSnapshotOf({
    authored: [web],
    review_requested: [api, idle],
    mentioned: [api],
  });
  render(<ListView />);
  const reviewTab = () => screen.getByRole('tab', { name: /^Review/ }).textContent;
  expect(reviewTab()).toBe('Review1');
  filterBy('#3');
  expect(reviewTab()).toBe('Review1');
  expect(screen.getByRole('heading', { name: 'No matches' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: /in Mentions/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '1 in Review requested' }));
  expect(cardTitles()).toEqual(['PR number 3']);
  expect(document.activeElement).toBe(screen.getByRole('searchbox'));
});

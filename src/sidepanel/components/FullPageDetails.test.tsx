import { fireEvent, render, screen, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { detailNode, detailReview } from '../../../tests/fixtures/github';
import type { PullRequest } from '../../lib/model';
import { stubDetailFetch } from '../../test/githubFetch';
import { buildAuth, buildPullRequest } from '../../test/panel';
import { aboutOpen, listFolded, wide } from '../state/fullPage';
import { details, expandedIds } from '../state/prDetail';
import { auth } from '../state/store';
import { FullPageDetails } from './FullPageDetails';
import { PullRequestCard } from './PullRequestCard';

beforeEach(() => {
  auth.value = buildAuth();
  wide.value = true;
  stubDetailFetch(() =>
    detailNode({ latestReviews: { nodes: [detailReview('alice', 'APPROVED')] } }),
  );
});

afterEach(() => {
  auth.value = undefined;
  details.value = {};
  expandedIds.value = [];
  aboutOpen.value = false;
  listFolded.value = false;
  wide.value = false;
});

const show = (overrides: Partial<PullRequest> = {}) =>
  render(
    <FullPageDetails
      pr={buildPullRequest({ labels: [{ name: 'bug', color: 'd73a4a' }], ...overrides })}
      id="detail"
    />,
  );
const button = (name: string) => screen.getByRole('button', { name });

describe('FullPageDetails', () => {
  it('keeps the facts around the pull request behind "Details", open from one to the next', async () => {
    const first = show();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(button('Details').getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button('Details'));
    const about = within(screen.getByRole('complementary', { name: 'Details' }));
    expect((await about.findByRole('list', { name: 'Reviewers' })).textContent).toContain('alice');
    expect(about.getByRole('list', { name: 'Labels: bug' })).toBeTruthy();
    first.unmount();
    show({ id: 'PR_other' });
    expect(screen.getByRole('complementary')).toBeTruthy();
    fireEvent.click(button('Details'));
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('folds the list for the changes, and when asked', () => {
    show();
    fireEvent.click(screen.getByRole('tab', { name: 'Changes' }));
    expect(listFolded.value).toBe(true);
    fireEvent.click(button('Show the list'));
    expect(listFolded.value).toBe(false);
    fireEvent.click(button('Hide the list'));
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(listFolded.value).toBe(false);
  });
});

it('a card is one line there: its main status, its title, and its number on GitHub', () => {
  const pr = buildPullRequest({
    title: 'Fix the flaky test',
    number: 42,
    reviewDecision: 'review_required',
    mergeable: 'conflicting',
  });
  render(
    <ul>
      <PullRequestCard pr={pr} unseen now={Date.now()} />
    </ul>,
  );
  const row = screen.getByRole('button', { name: 'Details for Fix the flaky test' });
  expect(row.textContent).toBe('Fix the flaky test');
  expect(row.querySelector('[data-tone="warning"]')).toBeTruthy();
  expect(document.getElementById(row.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(
    /conflict/i,
  );
  expect(screen.getByRole('link').textContent).toBe('#42');
  fireEvent.click(row);
  expect(expandedIds.value).toEqual([pr.id]);
});

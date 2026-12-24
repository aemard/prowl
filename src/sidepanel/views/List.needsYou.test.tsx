import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { buildSnapshotOf } from '../../test/panel';
import { prLocal, snapshot } from '../state/store';
import { ListView } from './List';
import { cardTitles, NOW, pr, withSections } from './List.test-support';

const toggle = () => screen.queryByRole('button', { name: /^Needs you/ });
const conflicts = {
  author: { login: 'octocat', avatarUrl: '', isBot: false },
  mergeable: 'conflicting',
} as const;
const asked = {
  author: { login: 'hubot', avatarUrl: '', isBot: false },
  requestedReviewers: ['octocat'],
};

describe('the "Needs you" filter', () => {
  it('counts and shows what the toolbar badge counts, leaving out snoozed ones', () => {
    const [broken, fine, snoozed] = [pr(1, conflicts), pr(2), pr(3, conflicts)];
    snapshot.value = buildSnapshotOf({ authored: [broken, fine, snoozed] });
    prLocal.value = {
      snoozed: { [snoozed.id]: new Date(NOW + 3_600_000).toISOString() },
      muted: {},
      seen: {},
    };
    render(<ListView />);
    expect(toggle()?.textContent).toBe('Needs you 1');
    expect(toggle()?.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle() as HTMLElement);
    expect(toggle()?.getAttribute('aria-pressed')).toBe('true');
    expect(cardTitles()).toEqual(['PR number 1']);
    fireEvent.click(toggle() as HTMLElement);
    expect(cardTitles()).toHaveLength(2);
  });

  it('opens the first section that has one, and says when a section has none', () => {
    withSections(['authored', 'review_requested']);
    snapshot.value = buildSnapshotOf({ authored: [pr(1)], review_requested: [pr(2, asked)] });
    render(<ListView />);
    fireEvent.click(toggle() as HTMLElement);
    expect(cardTitles()).toEqual(['PR number 2']);
    fireEvent.click(screen.getByRole('tab', { name: /^Mine/ }));
    expect(screen.getByText('Nothing in “Created by me” needs you.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filter' }));
    expect(cardTitles()).toEqual(['PR number 1']);
    expect(toggle()?.getAttribute('aria-pressed')).toBe('false');
  });

  it('is not there when nothing needs the viewer', () => {
    snapshot.value = buildSnapshotOf({ authored: [pr(1)] });
    render(<ListView />);
    expect(toggle()).toBeNull();
  });
});

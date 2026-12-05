import { fireEvent, render, screen, within } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSnapshotOf } from '../../test/panel';
import { prLocal, settings, snapshot } from '../state/store';
import { filterQuery, ListView } from './List';
import { cardTitles, NOW, observer, pr, withSections } from './List.test-support';

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW - days * DAY).toISOString();
const failing = {
  state: 'failure',
  total: 1,
  passed: 0,
  failed: 1,
  pending: 0,
  neutral: 0,
} as const;

const active = pr(1, { title: 'Active', updatedAt: daysAgo(1) });
const parked = pr(2, { title: 'Parked experiment', updatedAt: daysAgo(40) });
const ancient = pr(3, { title: 'Ancient docs', updatedAt: daysAgo(90) });
const snoozedOld = pr(4, { title: 'Snoozed and old', updatedAt: daysAgo(70) });

const fold = () => screen.getByRole('button', { name: /^No activity for 30 days/ });
const foldList = () =>
  screen.queryByRole('list', { name: 'Created by me pull requests with no activity for 30 days' });

describe('inactive pull requests', () => {
  beforeEach(() => {
    withSections(['authored', 'mentioned']);
    snapshot.value = buildSnapshotOf({
      authored: [active, parked, ancient, snoozedOld],
      mentioned: [],
    });
    prLocal.value = {
      snoozed: { [snoozedOld.id]: new Date(NOW + 3_600_000).toISOString() },
      muted: {},
      seen: {},
    };
  });

  it('folds them, counted and closed, above the snoozed fold; the tab counts the list', () => {
    render(<ListView />);
    expect(cardTitles()).toEqual(['Active']);
    expect(fold().textContent).toBe('No activity for 30 days (2)');
    expect(fold().getAttribute('aria-expanded')).toBe('false');
    const toggles = [...document.querySelectorAll('.list__aside-toggle')].map((b) => b.textContent);
    // Snoozed wins: the old snoozed PR is counted there only.
    expect(toggles).toEqual(['No activity for 30 days (2)', 'Snoozed (1)']);
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Mine1');

    fireEvent.click(fold());
    expect(fold().getAttribute('aria-expanded')).toBe('true');
    const list = foldList() as HTMLElement;
    expect(within(list).getByRole('link', { name: /^Parked experiment/ })).toBeTruthy();
    // Inside, a card says for how long nothing happened, not when it was opened.
    expect(within(list).getByText('No activity for 40 days')).toBeTruthy();
    expect(within(list).queryByText(/^Opened /)).toBeNull();
    const facts = list.querySelector('[id$="-facts"]')?.textContent ?? '';
    expect(facts).toContain('No activity for 40 days');
  });

  it('never folds a pull request that waits on you', () => {
    const me = { login: 'octocat', avatarUrl: '', isBot: false };
    snapshot.value = buildSnapshotOf({
      authored: [
        pr(5, { title: 'Red and old', author: me, checks: failing, updatedAt: daysAgo(60) }),
      ],
      mentioned: [],
    });
    render(<ListView />);
    expect(cardTitles()).toEqual(['Red and old']);
    expect(screen.queryByRole('button', { name: /^No activity/ })).toBeNull();
  });

  it('says so and opens the fold when everything in the section is inactive', () => {
    snapshot.value = buildSnapshotOf({ authored: [parked, ancient], mentioned: [] });
    render(<ListView />);
    expect(screen.getByText('No activity in the loaded pull requests for 30 days.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'No pull requests' })).toBeNull();
    expect(fold().getAttribute('aria-expanded')).toBe('true');
    expect(cardTitles()).toEqual(['Parked experiment', 'Ancient docs']);
    // Closing it is the user's choice for the session.
    fireEvent.click(fold());
    expect(foldList()).toBeNull();
  });

  it('searches the fold with the quick filter and opens it on a match', () => {
    render(<ListView />);
    fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'docs' } });
    expect(filterQuery.value).toBe('docs');
    expect(fold().textContent).toBe('No activity for 30 days (1)');
    expect(fold().getAttribute('aria-expanded')).toBe('true');
    expect(cardTitles()).toEqual(['Ancient docs']);
    expect(screen.queryByText(/^No activity in the loaded/)).toBeNull();
    // A filter that matches only the list leaves the fold out.
    fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'active' } });
    expect(screen.queryByRole('button', { name: /^No activity/ })).toBeNull();
    // Cleared, it is closed again.
    fireEvent.input(screen.getByRole('searchbox'), { target: { value: '' } });
    expect(fold().getAttribute('aria-expanded')).toBe('false');
  });

  it('follows the setting, and folds nothing when it is off', () => {
    settings.value = { ...settings.value, foldInactiveAfterDays: 60 };
    const { unmount } = render(<ListView />);
    expect(screen.getByRole('button', { name: 'No activity for 60 days (1)' })).toBeTruthy();
    unmount();
    settings.value = { ...settings.value, foldInactiveAfterDays: 0 };
    render(<ListView />);
    expect(cardTitles()).toEqual(['Active', 'Parked experiment', 'Ancient docs']);
    expect(screen.queryByRole('button', { name: /^No activity/ })).toBeNull();
  });

  it('marks folded cards seen only while the fold is open', () => {
    const send = vi.spyOn(chrome.runtime, 'sendMessage');
    render(<ListView />);
    const observed = () => observer().targets.map((t) => (t as HTMLElement).dataset.prId);
    expect(observed()).toEqual([active.id]);
    fireEvent.click(fold());
    expect(observed()).toEqual([active.id, parked.id, ancient.id]);
    observer().show([parked.id]);
    vi.advanceTimersByTime(1500);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'markSeen', prIds: [parked.id] }),
    );
  });
});

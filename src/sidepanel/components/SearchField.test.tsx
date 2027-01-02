import { act, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { buildAuth, buildPullRequest, buildSnapshotOf } from '../../test/panel';
import { filterQuery } from '../state/listContext';
import { auth, snapshot } from '../state/store';
import { Header } from './Header';
import { openSearch } from './SearchField';

beforeEach(() => {
  auth.value = buildAuth();
  snapshot.value = buildSnapshotOf({ authored: [buildPullRequest()] });
});

afterEach(() => {
  auth.value = undefined;
  snapshot.value = undefined;
  location.hash = '';
});

const button = () => screen.queryByRole('button', { name: 'Search pull requests' });
const field = () => screen.queryByRole<HTMLInputElement>('searchbox');
const type = (value: string) => fireEvent.input(field() as HTMLElement, { target: { value } });

it('takes the header over, and gives it back with the focus on its button', () => {
  render(<Header />);
  expect(field()).toBeNull();
  fireEvent.click(button() as HTMLElement);
  expect(document.activeElement).toBe(field());
  expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
    'Back to pull requests',
  ]);
  // The heading stays for assistive tech.
  expect(screen.getByRole('heading', { name: 'Prowl' })).toBeTruthy();
  // It is a screen: leaving the field does not close it, and `/` comes back to it.
  type('web');
  act(() => field()?.blur());
  expect(field()?.value).toBe('web');
  act(openSearch);
  expect(document.activeElement).toBe(field());

  fireEvent.click(screen.getByRole('button', { name: 'Back to pull requests' }));
  expect(field()).toBeNull();
  expect(filterQuery.value).toBe('');
  expect(document.activeElement).toBe(button());
});

it('closes on Escape, typed text or not', () => {
  render(<Header />);
  act(openSearch);
  type('web');
  fireEvent.keyDown(field() as HTMLElement, { key: 'Escape' });
  expect(field()).toBeNull();
  expect(filterQuery.value).toBe('');
});

it('is not offered before the first list', () => {
  snapshot.value = undefined;
  render(<Header />);
  expect(button()).toBeNull();
  act(openSearch);
  expect(field()).toBeNull();
});

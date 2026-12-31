import { act, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { buildAuth, buildPullRequest, buildSnapshotOf } from '../../test/panel';
import { filterQuery } from '../state/listContext';
import { auth, snapshot } from '../state/store';
import { Header } from './Header';
import { focusSearch } from './SearchField';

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

it('opens from its button with the cursor in it, and closes when left empty', () => {
  render(<Header />);
  expect(field()).toBeNull();
  fireEvent.click(button() as HTMLElement);
  expect(document.activeElement).toBe(field());
  expect(button()).toBeNull();
  // The heading stays for assistive tech.
  expect(screen.getByRole('heading', { name: 'Prowl' })).toBeTruthy();
  act(() => field()?.blur());
  expect(field()).toBeNull();
});

it('stays while it holds text, and Escape empties and closes it', () => {
  render(<Header />);
  act(focusSearch);
  type('web');
  expect(filterQuery.value).toBe('web');
  act(() => field()?.blur());
  expect(field()?.value).toBe('web');
  act(focusSearch);
  expect(document.activeElement).toBe(field());
  // Emptied by hand, it is still being typed in.
  type('');
  expect(field()).not.toBeNull();
  fireEvent.keyDown(field() as HTMLElement, { key: 'Escape' });
  expect(filterQuery.value).toBe('');
  expect(document.activeElement).toBe(button());
});

it('keeps the text through Settings without taking the focus back', () => {
  render(<Header />);
  act(focusSearch);
  type('web');
  act(() => {
    location.hash = '#/settings';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(field()).toBeNull();
  act(() => {
    location.hash = '';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  expect(field()?.value).toBe('web');
  expect(document.activeElement).toBe(document.body);
});

it('is not offered before the first list', () => {
  snapshot.value = undefined;
  render(<Header />);
  expect(button()).toBeNull();
});

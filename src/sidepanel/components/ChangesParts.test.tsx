/** The full page's Changes: one part of them alone, how they are shown, and a file's menu. */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { changedFiles, commitsResponse, viewedResponse } from '../../../tests/fixtures/files';
import { jsonResponse } from '../../../tests/fixtures/http';
import { buildAuth, buildPullRequest } from '../../test/panel';
import { changes, viewedFiles } from '../state/changes';
import { splitDiff } from '../state/listContext';
import { commitLists, parts } from '../state/parts';
import { auth } from '../state/store';
import { Changes } from './Changes';
import { toasts } from './ui/Toast';

const pr = buildPullRequest();
let part: () => Response;
let commits: () => Response;
const asked: string[] = [];

beforeEach(() => {
  auth.value = buildAuth();
  asked.length = 0;
  part = () => jsonResponse({ files: changedFiles().slice(1, 2) });
  commits = () => jsonResponse({ data: commitsResponse() });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (/\/(commits|compare)\//.test(url)) {
      asked.push(url.replace(/.*\/(commits|compare)/, '$1'));
      return part();
    }
    if (url.includes('/files'))
      return jsonResponse([{ ...changedFiles()[0], status: 'added' }, ...changedFiles().slice(1)]);
    const { query } = JSON.parse(String(init.body));
    return query.includes('ProwlCommits') ? commits() : jsonResponse({ data: viewedResponse([]) });
  });
});
afterEach(() => {
  changes.value = {};
  viewedFiles.value = {};
  commitLists.value = {};
  parts.value = {};
  splitDiff.value = false;
  toasts.value = [];
  auth.value = undefined;
  vi.unstubAllGlobals();
});

const picker = () => screen.findByRole('combobox', { name: 'Changes to show' });
const pick = async (label: string) => {
  const select = (await picker()) as HTMLSelectElement;
  const option = [...select.options].find(({ text }) => text === label);
  fireEvent.change(select, { target: { value: option?.value } });
};
const shownFiles = () => [...document.querySelectorAll('.diff__path')].map((p) => p.textContent);

it('reads one commit alone, without comments nor marks, and says why it did not load', async () => {
  part = () => jsonResponse({ message: 'Server Error' }, { status: 500 });
  render(<Changes pr={pr} />);
  await pick('Remove the cart reducers');
  await screen.findByText('Could not load');
  part = () => jsonResponse({ files: changedFiles().slice(1, 2) });
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(shownFiles()).toEqual(['src/checkout/reducers.ts']));
  expect(asked).toEqual(Array(2).fill(`commits/${'b'.repeat(40)}`));
  expect(screen.queryByRole('button', { name: /^Comment on/ })).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
});

it('goes back to all the changes when a push takes the commit away', async () => {
  const { rerender } = render(<Changes pr={pr} />);
  await pick('Remove the cart reducers');
  await waitFor(() => expect(shownFiles()).toHaveLength(1));
  commits = () => jsonResponse({ data: commitsResponse(null) });
  const nodes = commitLists.value[pr.id]?.commits?.filter(({ title }) => !/Remove/.test(title));
  act(() => {
    commitLists.value = { [pr.id]: { key: '', commits: nodes ?? [] } };
  });
  rerender(<Changes pr={pr} />);
  await waitFor(() => expect(shownFiles()).toHaveLength(3));
});

it('offers no choice when the commits cannot be read', async () => {
  commits = () => jsonResponse({ message: 'Server Error' }, { status: 500 });
  render(<Changes pr={pr} />);
  await waitFor(() => expect(shownFiles()).toHaveLength(3));
  expect(screen.queryByRole('combobox')).toBeNull();
});

it('shows side by side, and folds every file', async () => {
  render(<Changes pr={pr} />);
  await waitFor(() => expect(shownFiles()).toHaveLength(3));
  const display = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    fireEvent.click(screen.getByText(name));
  };
  display('Side by side');
  await waitFor(() => expect(document.querySelectorAll('.diff__before').length).toBeGreaterThan(0));
  expect(document.querySelector('.diff__before')?.getAttribute('aria-hidden')).toBe('true');
  display('Collapse all files');
  const open = () => document.querySelectorAll('.diff > details[open]').length;
  expect(open()).toBe(0);
  display('Expand all files');
  expect(open()).toBe(3);
});

it('marks added and renamed files, and copies a path', async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
  render(<Changes pr={pr} />);
  await waitFor(() => expect(shownFiles()).toHaveLength(3));
  const marks = [...document.querySelectorAll('.changes__status')].map((m) => m.textContent);
  expect(marks).toEqual(['Added', 'Renamed']);
  fireEvent.click(screen.getByRole('button', { name: 'More actions for src/checkout/session.ts' }));
  const link = screen.getByRole('menuitem', { name: 'View on GitHub' }) as HTMLAnchorElement;
  expect(link.href).toMatch(/\/blob\/d{40}\/src\/checkout\/session\.ts$/);
  fireEvent.click(screen.getByText('Copy path'));
  await waitFor(() => expect(toasts.value[0]?.message).toBe('Path copied'));
  expect(writeText).toHaveBeenCalledWith('src/checkout/session.ts');
});

import { act, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changedFiles, viewedResponse } from '../../../tests/fixtures/files';
import { jsonResponse } from '../../../tests/fixtures/http';
import { threadNode, threadsResponse } from '../../../tests/fixtures/threads';
import { buildAuth, buildPullRequest } from '../../test/panel';
import { changes, spacesHidden, viewedFiles } from '../state/changes';
import { queuedReviews } from '../state/queuedReview';
import { reviewDrafts } from '../state/reviewDrafts';
import { reviewThreads } from '../state/reviewThreads';
import { auth } from '../state/store';
import { Changes } from './Changes';
import { ReviewActions } from './ReviewActions';
import { toasts } from './ui/Toast';

const session = 'src/checkout/session.ts';
let files: () => Response;
let comment: () => Response;
let mark: () => Response;
const approved = vi.fn();
const fetch = vi.fn(async (url: string, init: RequestInit) => {
  if (url.endsWith('/comments')) return comment();
  if (url.includes('/files')) return files();
  const { query, variables } = JSON.parse(String(init.body));
  if (query.includes('ProwlViewedFiles')) return jsonResponse({ data: viewedResponse([]) });
  if (query.includes('ProwlMarkViewed')) return mark();
  if (query.includes('ProwlApprove')) {
    approved(variables);
    return jsonResponse({ data: { addPullRequestReview: { pullRequestReview: { id: 'r' } } } });
  }
  return jsonResponse({
    data: threadsResponse([
      threadNode('1', { path: session, line: 42 }),
      threadNode('2', { path: session, line: 41, diffSide: 'LEFT' }),
      threadNode('3', { path: session, line: 900 }),
    ]),
  });
});

const pr = buildPullRequest({ unresolvedThreads: 3 });
const show = () =>
  render(
    <>
      <ReviewActions pr={pr} />
      <Changes pr={pr} />
    </>,
  );
const numbers = (line: number) =>
  screen.findAllByRole('button', { name: `Comment on ${session}:${line}` });
const display = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'Display' }));
  fireEvent.click(screen.getByText(name));
};
const write = (text: string) => {
  const box = screen.getByRole('textbox') as HTMLTextAreaElement;
  fireEvent.input(box, { target: { value: text } });
  return box;
};

beforeEach(() => {
  auth.value = buildAuth();
  files = () => jsonResponse(changedFiles());
  comment = () => jsonResponse({ id: 1 });
  mark = () => jsonResponse({ data: {} });
  vi.stubGlobal('fetch', fetch);
});
afterEach(() => {
  changes.value = {};
  viewedFiles.value = {};
  spacesHidden.value = false;
  reviewThreads.value = {};
  reviewDrafts.value = {};
  queuedReviews.value = {};
  toasts.value = [];
  auth.value = undefined;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('reading', () => {
  it('puts each conversation under its line', async () => {
    show();
    await waitFor(() => expect(document.querySelectorAll('.review-thread')).toHaveLength(2));
    const line = (kind: string) => document.querySelectorAll(`.diff__line[data-kind="${kind}"]`);
    expect(line('del')[0]?.querySelectorAll('.review-thread')).toHaveLength(1);
    expect(line('add')[1]?.querySelectorAll('.review-thread')).toHaveLength(1);
    expect(screen.getByText('docs/flow.png → docs/checkout.png')).toBeTruthy();
  });

  it('says why the diff did not load, and tries again', async () => {
    files = () => jsonResponse({ message: 'Server Error' }, { status: 500 });
    show();
    await screen.findByText('Could not load');
    files = () => jsonResponse(changedFiles());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(session)).toBeTruthy();
  });

  it('leaves large files folded', async () => {
    const patch = `@@ -0,0 +1,1600 @@\n${'+x\n'.repeat(1600)}`;
    files = () => jsonResponse([{ ...changedFiles()[0], patch }]);
    show();
    await screen.findByText(session);
    const file = document.querySelector('.diff details') as HTMLDetailsElement;
    expect(file.open).toBe(false);
    act(() => {
      file.open = true;
      fireEvent(file, new Event('toggle'));
    });
    expect(file.querySelectorAll('.diff__line')).toHaveLength(1600);
  });

  it('takes the viewed mark back when GitHub refuses it', async () => {
    mark = () => jsonResponse({ errors: [{ message: 'Nope' }] });
    show();
    const box = (await screen.findByRole('checkbox', {
      name: `Viewed on ${session}`,
    })) as HTMLInputElement;
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    await waitFor(() => expect(box.checked).toBe(false));
    expect(toasts.value[0]?.message).toMatch(/^Viewed failed: /);
  });
});

describe('many files', () => {
  const many = () =>
    Array.from({ length: 9 }, (_, n) => ({
      ...changedFiles()[1],
      filename: n ? `src/part${n}/file${n}.ts` : 'pnpm-lock.yaml',
      patch: n === 1 ? '@@ -1,1 +1,1 @@\n-a\n+  a' : changedFiles()[1]?.patch,
    }));

  it('finds a file by its name, and folds what a tool wrote', async () => {
    files = () => jsonResponse(many());
    show();
    const field = await screen.findByRole('searchbox', { name: 'Filter files' });
    const open = [...document.querySelectorAll<HTMLDetailsElement>('.diff details')];
    expect(open.map((file) => file.open).slice(0, 2)).toEqual([false, true]);
    fireEvent.input(field, { target: { value: 'PART3' } });
    const names = [...document.querySelectorAll('.changes__name')].map((n) => n.textContent);
    expect(names).toEqual(['file3.ts']);
    expect(document.querySelectorAll('.diff')).toHaveLength(9);
  });

  it('hides the changes of white space on demand', async () => {
    files = () => jsonResponse(many());
    show();
    await screen.findByRole('searchbox');
    display('Hide whitespace');
    const file = document.querySelectorAll('.diff')[1];
    expect(file?.querySelectorAll('[data-kind="same"]')).toHaveLength(1);
    expect(file?.querySelector('[data-kind="add"], [data-kind="del"]')).toBeNull();
  });

  it('says when the hidden lines cannot be read', async () => {
    files = () => jsonResponse(changedFiles().slice(0, 1));
    show();
    const [more] = await screen.findAllByRole('button', { name: 'Show more lines' });
    fetch.mockImplementationOnce(async () => jsonResponse({ encoding: 'none', content: '' }));
    fireEvent.click(more as HTMLElement);
    await waitFor(() => expect(toasts.value[0]?.message).toMatch(/^Show more lines failed: /));
    fireEvent.click(screen.getByRole('button', { name: 'Display' }));
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Hide whitespace' })).toBeNull();
  });
});

describe('commenting', () => {
  it('suggests a change of the lines, which Ctrl and Enter send', async () => {
    show();
    fireEvent.click((await numbers(43))[0] as HTMLElement);
    fireEvent.click((await numbers(41)).at(-1) as HTMLElement, { shiftKey: true });
    write('Shorter:');
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a change' }));
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(box.value).toMatch(/^Shorter:\n\n```suggestion\n {2}useEffect\(.*\n.*\n.*\]\);\n```$/);
    expect(screen.queryByRole('button', { name: 'Suggest a change' })).toBeNull();
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(toasts.value[0]?.message).toMatch(/^Commented on/));
  });

  it('suggests nothing for a removed line', async () => {
    show();
    fireEvent.click((await numbers(41))[0] as HTMLElement);
    expect(screen.queryByRole('button', { name: 'Suggest a change' })).toBeNull();
  });

  it('keeps a comment GitHub refused, with the reason under it', async () => {
    comment = () => jsonResponse({ message: 'line must be part of the diff' }, { status: 422 });
    show();
    fireEvent.click((await numbers(38))[0] as HTMLElement);
    const box = write('Why here?');
    fireEvent.click(document.querySelector('.review-thread__send button') as HTMLElement);
    expect((await screen.findByRole('alert')).textContent).toContain('part of the diff');
    expect(box.value).toBe('Why here?');
  });

  it('sends the comments that wait with the approval, on the commit they are about', async () => {
    show();
    fireEvent.click((await numbers(43))[0] as HTMLElement);
    write('First');
    fireEvent.click((await numbers(42))[0] as HTMLElement, { shiftKey: true });
    expect(screen.getByRole('textbox', { name: `Comment on ${session}:42-43` })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add to review' }));
    const sha = queuedReviews.value[pr.id]?.sha;

    // The code moves: the comment is still there, and another one cannot join it.
    act(() => {
      const entry = changes.value[pr.id];
      if (entry) changes.value = { [pr.id]: { ...entry, sha: 'e'.repeat(40) } };
    });
    expect(screen.getByRole('list', { name: 'Not sent yet' }).textContent).toContain('First');
    fireEvent.click((await numbers(38))[0] as HTMLElement);
    expect(screen.queryByRole('button', { name: 'Add to review' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Approve/ }));
    await waitFor(() => expect(queuedReviews.value).toEqual({}));
    expect(approved.mock.calls[0]?.[0]).toMatchObject({
      oid: sha,
      threads: [{ path: session, line: 43, startLine: 42, startSide: 'LEFT', body: 'First' }],
    });
  });

  it('asks before the tab closes on a comment that waits, and gives its text back', async () => {
    const closing = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    show();
    fireEvent.click((await numbers(38))[0] as HTMLElement);
    write('Later');
    expect(closing()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Add to review' }));
    expect(closing()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: `Remove ${session}:38` }));
    expect(closing()).toBe(false);
    fireEvent.click((await numbers(38))[0] as HTMLElement);
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Later');
  });
});

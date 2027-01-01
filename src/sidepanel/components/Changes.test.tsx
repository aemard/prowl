import { act, fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changedFiles } from '../../../tests/fixtures/files';
import { jsonResponse } from '../../../tests/fixtures/http';
import { threadNode, threadsResponse } from '../../../tests/fixtures/threads';
import { buildAuth, buildPullRequest } from '../../test/panel';
import { changes } from '../state/changes';
import { wide } from '../state/fullPage';
import { reviewDrafts } from '../state/reviewDrafts';
import { reviewThreads } from '../state/reviewThreads';
import { auth } from '../state/store';
import { Changes } from './Changes';
import { ReviewThreads } from './ReviewThreads';
import { toasts } from './ui/Toast';

const session = 'src/checkout/session.ts';
let files: () => Response;
let comment: () => Response;
const fetch = vi.fn(async (url: string) => {
  if (url.endsWith('/comments')) return comment();
  if (url.includes('/files')) return files();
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
      <ReviewThreads pr={pr} id="d" />
      <Changes pr={pr} id="d" />
    </>,
  );

describe('Changes', () => {
  beforeEach(() => {
    auth.value = buildAuth();
    wide.value = true;
    files = () => jsonResponse(changedFiles());
    comment = () => jsonResponse({ id: 1 });
    vi.stubGlobal('fetch', fetch);
  });
  afterEach(() => {
    wide.value = false;
    changes.value = {};
    reviewThreads.value = {};
    reviewDrafts.value = {};
    toasts.value = [];
    auth.value = undefined;
    fetch.mockClear();
    vi.unstubAllGlobals();
  });

  it('puts each conversation under its line, and the others in the list', async () => {
    show();
    await screen.findByText('In the changes below: 2');
    const line = (kind: string) => document.querySelectorAll(`.diff__line[data-kind="${kind}"]`);
    expect(line('del')[0]?.querySelectorAll('.review-thread')).toHaveLength(1);
    expect(line('add')[1]?.querySelectorAll('.review-thread')).toHaveLength(1);
    expect(document.querySelectorAll('.review-threads .review-thread')).toHaveLength(1);
    expect(screen.getByText('docs/flow.png → docs/checkout.png')).toBeTruthy();
  });

  it('keeps a comment GitHub refused, with the reason under it', async () => {
    comment = () => jsonResponse({ message: 'line must be part of the diff' }, { status: 422 });
    show();
    const [number] = await screen.findAllByRole('button', { name: `Comment on ${session}:38` });
    fireEvent.click(number as HTMLElement);
    const box = screen.getByRole('textbox', { name: `Comment on ${session}:38` });
    fireEvent.input(box, { target: { value: 'Why here?' } });
    fireEvent.click(screen.getByText('Comment', { selector: '.ui-button__label' }));
    expect((await screen.findByRole('alert')).textContent).toContain('part of the diff');
    expect((box as HTMLTextAreaElement).value).toBe('Why here?');
  });

  it('says why the diff did not load, and tries again', async () => {
    files = () => jsonResponse({ message: 'Server Error' }, { status: 500 });
    show();
    await screen.findByText('Could not load');
    files = () => jsonResponse(changedFiles());
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(session)).toBeTruthy();
  });

  it('leaves large files folded, and links to GitHub past the files it reads', async () => {
    const patch = `@@ -0,0 +1,700 @@\n${'+x\n'.repeat(700)}`;
    const [first] = changedFiles();
    files = () =>
      jsonResponse(Array.from({ length: 100 }, (_, n) => ({ ...first, filename: `f${n}`, patch })));
    show();
    expect(await screen.findByText(/only on GitHub/i)).toBeTruthy();
    const file = document.querySelector('details') as HTMLDetailsElement;
    expect(file.open).toBe(false);
    act(() => {
      file.open = true;
      fireEvent(file, new Event('toggle'));
    });
    expect(file.querySelectorAll('.diff__line')).toHaveLength(700);
  });
});

import { act, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { changedFiles, viewedResponse } from '../../../tests/fixtures/files';
import { jsonResponse } from '../../../tests/fixtures/http';
import { buildAuth, buildPullRequest } from '../../test/panel';
import { changes, setViewed, viewedFiles } from '../state/changes';
import { queueComment, queuedReviews } from '../state/queuedReview';
import { reviewDrafts } from '../state/reviewDrafts';
import { auth } from '../state/store';
import { Changes } from './Changes';
import { ReviewActions } from './ReviewActions';
import { toasts } from './ui/Toast';

/** A push that arrives while the changes are read and a comment is written. */
const session = 'src/checkout/session.ts';
const [BEFORE, AFTER] = ['1'.repeat(40), '2'.repeat(40)] as const;
let files: () => Promise<unknown>;
let viewed: () => Promise<string[]>;
const approved = vi.fn();
const fetch = vi.fn(async (url: string, init: RequestInit) => {
  if (url.includes('/files')) return jsonResponse(await files());
  const { query, variables } = JSON.parse(String(init.body));
  if (query.includes('ProwlViewedFiles'))
    return jsonResponse({ data: viewedResponse(await viewed()) });
  if (query.includes('ProwlApprove')) {
    approved(variables);
    return jsonResponse({ data: { addPullRequestReview: { pullRequestReview: { id: 'r' } } } });
  }
  return jsonResponse({ data: {} });
});

const at = (sha: string, paths?: string[]) =>
  changedFiles()
    .filter(({ filename }) => !paths || paths.includes(filename))
    .map((file) => ({ ...file, contents_url: `https://api.github.com/x?ref=${sha}` }));
const pr = buildPullRequest({ headSha: BEFORE, unresolvedThreads: 0 });
const ui = (headSha: string) => (
  <>
    <ReviewActions pr={{ ...pr, headSha }} />
    <Changes pr={{ ...pr, headSha }} />
  </>
);
const line = async (number: number) =>
  (await screen.findAllByRole('button', { name: `Comment on ${session}:${number}` })).at(
    -1,
  ) as HTMLElement;
const shownAt = (sha: string) => waitFor(() => expect(changes.value[pr.id]?.sha).toBe(sha));

beforeEach(() => {
  auth.value = buildAuth();
  files = async () => at(BEFORE);
  viewed = async () => [];
  approved.mockClear();
  vi.stubGlobal('fetch', fetch);
});

afterEach(() => {
  changes.value = {};
  viewedFiles.value = {};
  queuedReviews.value = {};
  reviewDrafts.value = {};
  toasts.value = [];
  auth.value = undefined;
  vi.unstubAllGlobals();
});

it('approves the commit whose changes are on the page, not the one pushed since', async () => {
  const { rerender } = render(ui(BEFORE));
  await shownAt(BEFORE);
  files = () => new Promise(() => {});
  rerender(ui(AFTER));
  fireEvent.click(screen.getByRole('button', { name: /^Approve/ }));
  await waitFor(() => expect(approved).toHaveBeenCalledOnce());
  expect(approved.mock.calls[0]?.[0].oid).toBe(BEFORE);
});

it('keeps the box, its lines and its text when the code moves', async () => {
  const { rerender } = render(ui(BEFORE));
  fireEvent.click(await line(43));
  fireEvent.click(await line(41), { shiftKey: true });
  const name = `Comment on ${session}:41-43`;
  fireEvent.input(screen.getByRole('textbox', { name }), { target: { value: 'Shorter?' } });
  files = async () => at(AFTER);
  rerender(ui(AFTER));
  await shownAt(AFTER);
  const box = await screen.findByRole<HTMLTextAreaElement>('textbox', { name });
  expect(box.value).toBe('Shorter?');
  expect(document.activeElement).toBe(box);
  expect(toasts.value).toEqual([]);
});

it('hands back the text when its line left the changes', async () => {
  const { rerender } = render(ui(BEFORE));
  fireEvent.click(await line(43));
  fireEvent.input(screen.getByRole('textbox'), { target: { value: 'Shorter?' } });
  files = async () => at(AFTER, ['src/checkout/reducers.ts']);
  rerender(ui(AFTER));
  await waitFor(() =>
    expect(toasts.value[0]?.message).toBe(
      `${session}:43 is no longer in the changes. Your comment was not sent.`,
    ),
  );
  expect(toasts.value[0]?.action?.label).toBe('Copy');
});

it('keeps the comments that wait when the same person signs in again, not for another', () => {
  queueComment(pr.id, BEFORE, { path: session, side: 'RIGHT', line: 1, body: 'Later' });
  act(() => {
    auth.value = { ...buildAuth(), createdAt: '2027-01-01T00:00:00Z' };
  });
  expect(queuedReviews.value[pr.id]?.comments).toHaveLength(1);
  act(() => {
    auth.value = { ...buildAuth(), viewer: { ...buildAuth().viewer, login: 'someone' } };
  });
  expect(queuedReviews.value).toEqual({});
});

it('reads the viewed files again when one was marked during the read', async () => {
  const reads: ((paths: string[]) => void)[] = [];
  viewed = () => new Promise((done) => reads.push(done));
  render(ui(BEFORE));
  await shownAt(BEFORE);
  await act(() => setViewed(pr, session, true));
  reads[0]?.([]);
  await waitFor(() => expect(reads).toHaveLength(2));
  expect(viewedFiles.value[pr.id]?.has(session)).toBe(true);
  reads[1]?.([session]);
  await act(async () => {});
  expect(viewedFiles.value[pr.id]?.has(session)).toBe(true);
});

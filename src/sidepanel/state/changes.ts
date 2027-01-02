/** The changed files of the pull request open on the full page: read on demand, never stored. */
import { signal } from '@preact/signals';
import { hideSpaces } from '../../lib/diffRows';
import { env } from '../../lib/env';
import { createGitHubClient } from '../../lib/github/client';
import { GitHubError } from '../../lib/github/errors';
import {
  type ChangedFile,
  type Changes,
  type DiffRow,
  fetchChanges,
  fetchLines,
  fetchViewed,
  markViewed,
} from '../../lib/github/files';
import { t } from '../../lib/i18n';
import { sameSignIn } from '../../lib/login';
import type { DiffSide, PullRequest, ReviewThread } from '../../lib/model';
import { showToast } from '../components/ui/Toast';
import { readClient } from './readClient';
import { reviewThreads } from './reviewThreads';
import { auth, onAccountChange } from './store';

interface ChangesEntry extends Partial<Changes> {
  /** The `changesKey` it was read for. */
  key: string;
  loading: boolean;
  error?: string;
}

/** PR id -> its changes. */
export const changes = signal<Readonly<Record<string, ChangesEntry>>>({});

/** Whether changes of white space only are shown as unchanged: until the page closes. */
export const spacesHidden = signal(false);

/** `files` as the page shows them. */
export const asShown = (files: ChangedFile[] | undefined) =>
  files && spacesHidden.value ? hideSpaces(files) : files;

/** All the files of a pull request as the page shows them. */
export const shownFiles = (prId: string) => asShown(changes.value[prId]?.files);

/** PR id -> the paths marked as viewed; absent when GitHub did not say. */
export const viewedFiles = signal<Readonly<Record<string, ReadonlySet<string>>>>({});

onAccountChange(() => {
  changes.value = {};
  viewedFiles.value = {};
});

/** The diff moves with the head commit and the branch it is compared with. */
export const changesKey = (pr: PullRequest) => `${pr.headSha} ${pr.baseRefName}`;

/** Reads the changes of `pr`, unless they are there or on their way; `again` after an error. */
export async function loadChanges(pr: PullRequest, again = false): Promise<void> {
  const session = auth.value;
  const key = changesKey(pr);
  const previous = changes.value[pr.id];
  if (!session || (previous?.key === key && !again)) return;
  // The previous diff stays on screen while the new one loads.
  const request: ChangesEntry = { ...previous, key, loading: true, error: undefined };
  changes.value = { ...changes.value, [pr.id]: request };
  const put = (entry: Partial<ChangesEntry>) => {
    if (!sameSignIn(auth.value, session) || changes.value[pr.id] !== request) return;
    changes.value = { ...changes.value, [pr.id]: { ...request, loading: false, ...entry } };
  };
  const client = readClient(session.token);
  // Only the check marks are missing when this fails.
  const readViewed = async (): Promise<void> => {
    const before = viewedFiles.value[pr.id];
    const viewed = await fetchViewed(client, pr.id);
    if (!sameSignIn(auth.value, session)) return;
    // A file was marked meanwhile, which this read may not know.
    if (viewedFiles.value[pr.id] !== before) return readViewed();
    viewedFiles.value = { ...viewedFiles.value, [pr.id]: viewed };
  };
  readViewed().catch(() => {});
  try {
    put(await fetchChanges(client, pr));
  } catch (error) {
    put({ error: error instanceof GitHubError ? error.message : t('somethingWentWrong') });
  }
}

/** The lines of a file at the commit its diff was read at; says so when they cannot be read. */
export async function readLines(pr: PullRequest, path: string): Promise<string[] | undefined> {
  const session = auth.value;
  if (!session) return undefined;
  try {
    const sha = changes.value[pr.id]?.sha ?? pr.headSha;
    return await fetchLines(readClient(session.token), pr, path, sha);
  } catch (error) {
    const reason = error instanceof GitHubError ? error.message : t('somethingWentWrong');
    showToast({ message: t('failed3', t('showMoreLines'), reason), tone: 'danger' });
    return undefined;
  }
}

/** Marks a file as viewed or not: at once here, taken back with a message if GitHub refuses. */
export async function setViewed(pr: PullRequest, path: string, viewed: boolean): Promise<void> {
  const session = auth.value;
  if (!session) return;
  const mark = (on: boolean) => {
    const paths = new Set(viewedFiles.value[pr.id]);
    if (on) paths.add(path);
    else paths.delete(path);
    viewedFiles.value = { ...viewedFiles.value, [pr.id]: paths };
  };
  mark(viewed);
  try {
    const client = createGitHubClient({ token: session.token, apiUrl: env.apiUrl });
    await markViewed(client, pr.id, path, viewed);
  } catch (error) {
    if (!sameSignIn(auth.value, session)) return;
    mark(!viewed);
    const reason = error instanceof GitHubError ? error.message : t('somethingWentWrong');
    showToast({ message: t('failed3', t('viewed'), reason), tone: 'danger' });
  }
}

export const isAt = ({ side, line }: { side: DiffSide; line: number | null }) =>
  side === 'LEFT' ? (row: DiffRow) => row.before === line : (row: DiffRow) => row.after === line;

/**
 * The open conversations shown in the diff, by the row they are on. Outdated ones, and those on
 * lines the diff does not show, are in the overview's list only.
 */
export function threadsInDiff(prId: string): Map<DiffRow, ReviewThread[]> {
  const placed = new Map<DiffRow, ReviewThread[]>();
  const files = shownFiles(prId);
  for (const thread of (files && reviewThreads.value[prId]?.threads) ?? []) {
    if (thread.outdated || thread.line === null) continue;
    const row = files?.find(({ path }) => path === thread.path)?.rows.find(isAt(thread));
    if (row) placed.set(row, [...(placed.get(row) ?? []), thread]);
  }
  return placed;
}

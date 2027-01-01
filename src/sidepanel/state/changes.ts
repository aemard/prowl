/** The changed files of the pull request open on the full page: read on demand, never stored. */
import { signal } from '@preact/signals';
import { GitHubError } from '../../lib/github/errors';
import { type Changes, type DiffRow, fetchChanges } from '../../lib/github/files';
import { t } from '../../lib/i18n';
import { sameSignIn } from '../../lib/login';
import type { PullRequest, ReviewThread } from '../../lib/model';
import { wide } from './fullPage';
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

onAccountChange(() => {
  changes.value = {};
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
  try {
    put(await fetchChanges(readClient(session.token), pr));
  } catch (error) {
    put({ error: error instanceof GitHubError ? error.message : t('somethingWentWrong') });
  }
}

const isAt = ({ side, line }: ReviewThread) =>
  side === 'LEFT' ? (row: DiffRow) => row.before === line : (row: DiffRow) => row.after === line;

/**
 * The open conversations shown in the diff, by the row they are on. Outdated ones, and those on
 * lines the diff does not show, stay in the list of conversations. None in the side panel.
 */
export function threadsInDiff(prId: string): Map<DiffRow, ReviewThread[]> {
  const placed = new Map<DiffRow, ReviewThread[]>();
  const files = wide.value ? changes.value[prId]?.files : undefined;
  for (const thread of (files && reviewThreads.value[prId]?.threads) ?? []) {
    if (thread.outdated || thread.line === null) continue;
    const row = files?.find(({ path }) => path === thread.path)?.rows.find(isAt(thread));
    if (row) placed.set(row, [...(placed.get(row) ?? []), thread]);
  }
  return placed;
}

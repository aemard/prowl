/** The parts of a pull request's changes the full page can show alone: read on demand. */
import { signal } from '@preact/signals';
import { fetchCommits, fetchPart, type PartPath } from '../../lib/github/commits';
import { GitHubError } from '../../lib/github/errors';
import type { ChangedFile } from '../../lib/github/files';
import { t } from '../../lib/i18n';
import { sameSignIn } from '../../lib/login';
import type { PullRequest } from '../../lib/model';
import { changesKey } from './changes';
import { onDemand } from './onDemand';
import { readClient } from './readClient';
import { auth, onAccountChange } from './store';

/** By pull request; only the choice of a part is missing when they cannot be read. */
export const { entries: commitLists, load: loadCommits } = onDemand(changesKey, fetchCommits);

interface Part {
  loading: boolean;
  files?: ChangedFile[];
  complete?: boolean;
  error?: string;
}
/** By what GitHub compared: two commits never compare differently later. */
export const parts = signal<Readonly<Record<string, Part>>>({});

onAccountChange(() => {
  parts.value = {};
});

/** What can be shown alone, with its name: nothing for a pull request of one commit. */
export function partsOf(prId: string): { value: PartPath; label: string }[] {
  const { commits = [], reviewed } = commitLists.value[prId] ?? {};
  const head = commits.at(-1)?.sha;
  if (commits.length < 2) return [];
  return [
    ...(reviewed && reviewed !== head
      ? [{ value: `compare/${reviewed}...${head}` as const, label: t('sinceYourReview') }]
      : []),
    ...commits.map(({ sha, title }) => ({ value: `commits/${sha}` as const, label: title })),
  ];
}

/** Reads `part`, unless it is there or on its way; `again` after an error. */
export async function loadPart(pr: PullRequest, part: PartPath, again = false): Promise<void> {
  const session = auth.value;
  if (!session || (parts.value[part] && !again)) return;
  const put = (entry: Part) => {
    if (sameSignIn(auth.value, session)) parts.value = { ...parts.value, [part]: entry };
  };
  put({ loading: true });
  try {
    put({ loading: false, ...(await fetchPart(readClient(session.token), pr, part)) });
  } catch (error) {
    const reason = error instanceof GitHubError ? error.message : t('somethingWentWrong');
    put({ loading: false, error: reason });
  }
}

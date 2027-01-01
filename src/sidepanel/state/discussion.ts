/** The description and conversation of the pull request on the full page: read on demand, never stored. */
import { signal } from '@preact/signals';
import { type Discussion, fetchDiscussion } from '../../lib/github/discussion';
import { GitHubError } from '../../lib/github/errors';
import { t } from '../../lib/i18n';
import { sameSignIn } from '../../lib/login';
import type { PullRequest } from '../../lib/model';
import { readClient } from './readClient';
import { auth, onAccountChange } from './store';

interface DiscussionEntry extends Partial<Discussion> {
  /** The PR's `updatedAt` it was read for. */
  key: string;
  error?: string;
}

/** PR id -> its discussion. */
export const discussions = signal<Readonly<Record<string, DiscussionEntry>>>({});

onAccountChange(() => {
  discussions.value = {};
});

/** Reads the discussion of `pr`, unless it is there or on its way; `again` after an error. */
export async function loadDiscussion(pr: PullRequest, again = false): Promise<void> {
  const session = auth.value;
  const previous = discussions.value[pr.id];
  if (!session || (previous?.key === pr.updatedAt && !again)) return;
  // The previous one stays on screen while the new one loads.
  const request: DiscussionEntry = { ...previous, key: pr.updatedAt, error: undefined };
  discussions.value = { ...discussions.value, [pr.id]: request };
  const put = (entry: Partial<DiscussionEntry>) => {
    if (!sameSignIn(auth.value, session) || discussions.value[pr.id] !== request) return;
    discussions.value = { ...discussions.value, [pr.id]: { ...request, ...entry } };
  };
  try {
    put(await fetchDiscussion(readClient(session.token), pr.id));
  } catch (error) {
    put({ error: error instanceof GitHubError ? error.message : t('somethingWentWrong') });
  }
}

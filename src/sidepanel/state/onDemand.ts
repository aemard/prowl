/** What the full page reads when it is shown: kept in memory by pull request, never stored. */
import { signal } from '@preact/signals';
import type { GitHubClient } from '../../lib/github/client';
import { GitHubError } from '../../lib/github/errors';
import { t } from '../../lib/i18n';
import { sameSignIn } from '../../lib/login';
import type { PullRequest } from '../../lib/model';
import { readClient } from './readClient';
import { auth, onAccountChange } from './store';

type Entry<T> = Partial<T> & {
  /** What it was read for; another key means the pull request has changed since. */
  key: string;
  error?: string;
};

/**
 * `entries` by PR id, and `load`, which reads one unless it is there or on its way (`again` after
 * an error). The previous one stays on screen while the new one loads.
 */
export function onDemand<T extends object>(
  keyOf: (pr: PullRequest) => string,
  read: (client: GitHubClient, id: string) => Promise<T>,
) {
  const entries = signal<Readonly<Record<string, Entry<T>>>>({});
  onAccountChange(() => {
    entries.value = {};
  });
  const load = async (pr: PullRequest, again = false): Promise<void> => {
    const session = auth.value;
    const key = keyOf(pr);
    const previous = entries.value[pr.id];
    if (!session || (previous?.key === key && !again)) return;
    const request = { ...previous, key, error: undefined } as Entry<T>;
    entries.value = { ...entries.value, [pr.id]: request };
    const put = (entry: Partial<Entry<T>>) => {
      if (!sameSignIn(auth.value, session) || entries.value[pr.id] !== request) return;
      entries.value = { ...entries.value, [pr.id]: { ...request, ...entry } };
    };
    try {
      put(await read(readClient(session.token), pr.id));
    } catch (error) {
      const reason = error instanceof GitHubError ? error.message : t('somethingWentWrong');
      put({ error: reason } as Partial<Entry<T>>);
    }
  };
  return { entries, load };
}

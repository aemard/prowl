/**
 * The search field's words put to GitHub: what Prowl has not loaded (closed and merged pull
 * requests, other repositories) and GitHub's qualifiers. Loads with the results, not the list.
 */
import { signal } from '@preact/signals';
import { GitHubError } from '../../lib/github/errors';
import { isNode } from '../../lib/github/fetchMergeState';
import { mapPullRequest } from '../../lib/github/mapPullRequest';
import { typedSearchQuery } from '../../lib/github/search';
import { SearchReader } from '../../lib/github/searchReader';
import { t } from '../../lib/i18n';
import { sameSignIn } from '../../lib/login';
import type { PullRequest } from '../../lib/model';
import { readClient } from './readClient';
import { auth, settings } from './store';

/** One page: enough to find a pull request; "Search on GitHub" has the rest. */
const RESULTS = 25;

interface Found {
  /** What was typed; another text means these are not its results. */
  text: string;
  prs: PullRequest[];
  error?: string;
}
export const found = signal<Found | undefined>(undefined);

/** Reads GitHub's results for `text` into `found`, unless `live()` says it is no longer wanted. */
export async function searchGitHub(text: string, live: () => boolean): Promise<void> {
  const session = auth.value;
  if (!session) return;
  const reader = new SearchReader(readClient(session.token), { rateLimit: null });
  const query = typedSearchQuery(text, settings.value);
  const result = await reader.page({ query, first: RESULTS, after: null }, false).then(
    ({ search }): Found => ({
      text,
      prs: (search?.nodes ?? []).filter(isNode).map(mapPullRequest),
      ...(search ? {} : { error: reader.partial[0]?.message ?? t('somethingWentWrong') }),
    }),
    (error: unknown): Found => ({
      text,
      prs: [],
      error: error instanceof GitHubError ? error.message : t('somethingWentWrong'),
    }),
  );
  if (live() && sameSignIn(auth.value, session)) found.value = result;
}

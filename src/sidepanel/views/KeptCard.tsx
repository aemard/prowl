import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { GitHubError } from '../../lib/github/errors';
import { isNode } from '../../lib/github/fetchMergeState';
import { mapPullRequest } from '../../lib/github/mapPullRequest';
import { PULL_REQUEST_QUERY, type PullRequestNode } from '../../lib/github/queries';
import { t } from '../../lib/i18n';
import { sameSignIn } from '../../lib/login';
import { showToast } from '../components/ui/Toast';
import { openInList, shownPr, wide } from '../state/fullPage';
import { expandedIds } from '../state/prDetail';
import { readClient } from '../state/readClient';
import { auth } from '../state/store';
import { ListCard } from './ListSections';
import type { LoadedListData } from './ListState';

/** Reads a pull request that no section has: a search result opened on the full page. */
async function readShown(id: string): Promise<void> {
  const session = auth.value;
  if (!session) return;
  try {
    const { node } = await readClient(session.token).graphql<{
      node: PullRequestNode | Record<string, never> | null;
    }>(PULL_REQUEST_QUERY, { id }, { partial: true });
    if (!isNode(node)) throw new GitHubError('not_found', t('thisPullRequestIsNotAvailable'));
    if (sameSignIn(auth.value, session) && expandedIds.value[0] === id)
      shownPr.value = mapPullRequest(node);
  } catch (error) {
    const reason = error instanceof GitHubError ? error.message : t('somethingWentWrong');
    if (sameSignIn(auth.value, session))
      showToast({ message: `${t('couldNotLoad')}. ${reason}`, tone: 'danger', durationMs: 0 });
  }
}

/**
 * The pull request open on the full page when the list does not have it: it was merged, answered,
 * hidden, or comes from a search. It stays until another is chosen, as it may be under review.
 */
export function KeptCard({ data }: { data: LoadedListData }) {
  const id = wide.value ? expandedIds.value[0] : undefined;
  const missing = id !== undefined && openInList.value !== id ? id : undefined;
  // Once the cards had their say: a click changes the open one before the list shows it.
  const [away, setAway] = useState<string>();
  useLayoutEffect(() => setAway(missing), [missing]);
  const shown = shownPr.value?.id === id ? shownPr.value : undefined;
  const pr = (id && data.snap.pullRequests[id]) || shown;
  const unknown = away !== undefined && away === missing && !pr;
  useEffect(() => {
    if (unknown && away) void readShown(away);
  }, [unknown, away]);
  if (!pr || !missing || away !== missing) return null;
  return (
    <div class="list__kept">
      <p class="list__kept-label">{t('notInThisList')}</p>
      <ul class="pr-list" aria-label={t('notInThisList')}>
        <ListCard key={pr.id} pr={pr} data={data} followed={false} kept />
      </ul>
    </div>
  );
}

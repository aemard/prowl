import { useEffect } from 'preact/hooks';
import { env } from '../../lib/env';
import { countMessage, formatNumber, t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { isSnoozed } from '../../lib/storage/prLocal';
import { GitHubLink } from '../components/GitHubLink';
import { LinkExternalIcon, SearchIcon } from '../components/icons';
import { EmptyState } from '../components/ui/EmptyState';
import { found, searchGitHub } from '../state/searchGitHub';
import { ListCard } from './ListSections';
import type { LoadedListData } from './ListState';

/** A pause in typing: one request per search, not one per letter. */
const TYPING_MS = 400;

/** The same words in GitHub's own search, which has every pull request. */
function SearchOnGitHub({ query }: { query: string }) {
  return (
    <GitHubLink
      class="list__github-search"
      href={`${env.webUrl}/search?type=pullrequests&q=${encodeURIComponent(query)}`}
    >
      {t('searchOnGitHub')}
      <LinkExternalIcon size={12} />
    </GitHubLink>
  );
}

/** GitHub's answer to `query`; undefined while it is on its way. */
function useGitHubSearch(query: string) {
  useEffect(() => {
    if (found.peek()?.text === query && !found.peek()?.error) return;
    let live = true;
    const timer = setTimeout(() => void searchGitHub(query, () => live), TYPING_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);
  return found.value?.text === query ? found.value : undefined;
}

/** The search screen's body: what to type until there is something to look for, then results. */
export function SearchResults(props: { data: LoadedListData; results: PullRequest[] }) {
  if (props.data.query.trim()) return <Results {...props} />;
  return <p class="list__search-end">{t('searchHint')}</p>;
}

/**
 * What the search finds, in one flat list: the loaded pull requests of every section at once
 * (folds would hide them), then GitHub's, closed ones included.
 */
function Results({ data, results }: { data: LoadedListData; results: PullRequest[] }) {
  const query = data.query.trim();
  const answer = useGitHubSearch(query);
  const loaded = new Map(results.map((pr) => [pr.id, pr]));
  const prs = [...results, ...(answer?.prs ?? []).filter(({ id }) => !loaded.has(id))];
  const github = <SearchOnGitHub query={query} />;
  const status = answer
    ? formatNumber(prs.length) + countMessage(prs.length, 'pullNounOne', 'pullNounOther')
    : t('searchingGitHub');
  return (
    <>
      {prs.length > 0 && (
        <ul class="pr-list" aria-label={t('searchResults')}>
          {prs.map((pr) => {
            // The poll's copy of a followed one knows its merge status; a closed one is news.
            const known = data.followed.get(pr.id);
            return (
              <ListCard
                key={pr.id}
                pr={known?.state === pr.state ? known : pr}
                data={data}
                followed={known !== undefined}
                snoozed={isSnoozed(data.local, pr.id, data.now)}
              />
            );
          })}
        </ul>
      )}
      <p class={answer ? 'sr-only' : 'list__search-end'} role="status">
        {status}
      </p>
      {answer?.error && (
        <p class="list__search-end" role="alert">
          {answer.error}
        </p>
      )}
      {answer && prs.length === 0 && !answer.error ? (
        <EmptyState
          icon={<SearchIcon size={24} />}
          title={t('noMatches')}
          description={t('nothingMatchesSearch', query)}
          action={github}
        />
      ) : (
        <p class="list__search-end">{github}</p>
      )}
    </>
  );
}

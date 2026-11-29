/**
 * One poll's worth of GitHub reads: every enabled section's search, the merge facts of the PRs
 * that left all sections, then merge facts of the PRs that changed. Requests run one after
 * another, as GitHub asks of clients to stay clear of secondary rate limits.
 */
import { t } from '../i18n';
import type {
  PrLocalState,
  PullRequest,
  RateLimit,
  Settings,
  Snapshot,
  TeamsState,
} from '../model';
import type { GitHubClient } from './client';
import { isNode, readMergeState } from './fetchMergeState';
import { type PreviousSnapshot, SearchContext } from './fetchSearch';
import { mapClosedState } from './mapPullRequest';
import { NODES_QUERY, type NodesData } from './queries';
import { filterByRepo, sectionScopes } from './search';

export interface FetchResult
  extends Pick<
    Snapshot,
    'pullRequests' | 'sections' | 'sectionCoverage' | 'sectionsPending' | 'mergeStateDue'
  > {
  /** What each searched section asked for (see `Snapshot.sectionScopes`). */
  sectionScopes: Record<string, string>;
  /** PR id -> when its merge facts were read (see `Snapshot.mergeStateAt`). */
  mergeStateAt: Record<string, string>;
  /** Sections that were skipped or loaded in part, section id -> readable reason. */
  sectionErrors: Record<string, string>;
  /** PR id -> keys of the followed teams whose search returned it (team section only). */
  teamRequests: Record<string, string[]>;
  /** Budget reported by the last response; null when nothing was requested. */
  rateLimit: RateLimit | null;
}

export type FetchSettings = Pick<
  Settings,
  'sections' | 'repoInclude' | 'repoExclude' | 'maxPerSection' | 'unfollowedTeams'
>;

const IDS_PER_QUERY = 100;
/**
 * Fetches every enabled section (`maxPerSection` most recently updated PRs each), dedupes PRs
 * across sections and applies the repo filters. A search GitHub refuses or gives up on, or a
 * custom query that is invalid, is reported in `sectionErrors` while the others still load; so
 * is the team section without `teams` to search. Any other failure throws the `GitHubError`, and
 * so does the first search failure (a `server` one first) when no search succeeded. Merge facts are read again only for PRs that
 * changed since `previous`, whose facts are unknown or older than `MERGE_STATE_MAX_AGE_MS`; the
 * others keep theirs. At most 20 merge states are fetched per poll, visible PRs first, oldest
 * reads first within each priority. Snoozed facts last one hour when unchanged; deferred facts
 * keep their values but are marked due for the next poll. Open PRs of `previous` that are no
 * longer in any section are looked up by id: merged or closed ones are kept (in no section) so
 * the diff can tell who merged or closed them; still-open ones are dropped. `onProgress`
 * publishes the list after each section while others are still to search (`pendingPublication`),
 * then before merge reads, then after each batch, with the ids of the next merge batch (empty
 * when finishing). This call stays alive
 * until enrichment finishes.
 */
export async function fetchPullRequests(
  client: GitHubClient,
  settings: FetchSettings,
  previous: PreviousSnapshot | null = null,
  teams: Pick<TeamsState, 'teams' | 'error' | 'incomplete'> | null = null,
  local: PrLocalState = { snoozed: {}, muted: {}, seen: {} },
  onProgress?: (result: FetchResult, mergePending: string[]) => Promise<void>,
  priorityIds: () => readonly string[] = () => [],
): Promise<FetchResult> {
  const result: FetchResult = {
    pullRequests: {},
    sections: {},
    sectionErrors: {},
    teamRequests: {},
    mergeStateAt: {},
    sectionScopes: sectionScopes(settings),
    rateLimit: null,
  };
  const context = new SearchContext(client, settings, previous, teams, result);
  await searchSections(context, onProgress);
  await readGone(context);
  await readMergeState({
    result,
    settings,
    previous,
    local,
    read: (query, variables) => context.read(query, variables),
    onProgress,
    priorityIds,
    partialErrors: context.partialErrors,
    reportPartial: (id, messages) => {
      result.sectionErrors[id] = t('mergeRequirementsUnreadable', context.problemText(messages));
      context.coverageFor(id, {
        hasMore: false,
        queries: [],
        ...result.sectionCoverage?.[id],
        partial: true,
      });
    },
  });
  return result;
}

/** The open PRs of `previous` that no search of this poll found (yet): `readGone` reads them. */
function unfound(context: SearchContext): PullRequest[] {
  const { settings, result, previous, excludedPrs } = context;
  const open = Object.values(previous?.pullRequests ?? {}).filter(
    ({ id, state }) => state === 'open' && !(id in result.pullRequests) && !excludedPrs.has(id),
  );
  return filterByRepo(open, settings);
}

/**
 * The result mid-search, as the panel and the diff see it. A section still to search keeps its
 * cached cards, coverage and error, as searched the way the previous poll did, if at all (what its
 * search finds is new to that). A searched section keeps the cached cards no search found yet: a
 * later section may, else `readGone` tells whether they were merged or closed. No card leaves the
 * list to come back, and the diff never takes a PR not read yet as gone.
 */
function pendingPublication(context: SearchContext, pending: Set<string>): FetchResult {
  const { result, previous } = context;
  const cached = <T>(own: Record<string, T> | undefined, before: Record<string, T> | undefined) => {
    const out = { ...own };
    for (const id of pending) {
      if (before?.[id] === undefined) delete out[id];
      else out[id] = before[id];
    }
    return out;
  };
  const publishing: FetchResult = {
    ...result,
    pullRequests: { ...result.pullRequests },
    sections: { ...result.sections },
    teamRequests: { ...result.teamRequests },
    sectionScopes: cached(result.sectionScopes, previous?.sectionScopes),
    sectionCoverage: cached(result.sectionCoverage, previous?.sectionCoverage),
    sectionErrors: cached(result.sectionErrors, previous?.sectionErrors),
    sectionsPending: [...pending],
  };
  const carried = new Map(unfound(context).map((pr) => [pr.id, pr]));
  for (const id of Object.keys(result.sectionScopes)) {
    const waiting = pending.has(id);
    const kept = (previous?.sections?.[id] ?? []).filter(
      (prId) => carried.has(prId) || (waiting && prId in result.pullRequests),
    );
    if (waiting || kept.length)
      publishing.sections[id] = [...new Set([...(result.sections[id] ?? []), ...kept])];
    for (const prId of kept) {
      const pr = carried.get(prId);
      const keys = previous?.teamRequests?.[prId];
      if (pr) publishing.pullRequests[prId] = pr;
      if (pr && keys) publishing.teamRequests[prId] = keys;
    }
  }
  return publishing;
}

async function searchSections(
  context: SearchContext,
  onProgress?: (result: FetchResult, mergePending: string[]) => Promise<void>,
) {
  const { settings } = context;
  // "Your turn" lists the other sections' PRs (`yourTurnIds`): there is nothing to search.
  const enabled = settings.sections.filter(
    (section) => section.enabled && section.kind !== 'your_turn',
  );
  const pending = new Set(enabled.map(({ id }) => id));
  for (const section of enabled) {
    await context.searchSection(section);
    pending.delete(section.id);
    // Nothing to publish until GitHub answered a search: a poll whose searches all fail fails.
    if (pending.size > 0 && onProgress && context.searched) {
      await onProgress(pendingPublication(context, pending), []);
    }
  }
  // Every search failed: the poll fails and backs off rather than pass with only errors.
  context.checkSearches();
}

async function readGone(context: SearchContext) {
  const { result } = context;
  const gone = unfound(context);
  for (let start = 0; start < gone.length; start += IDS_PER_QUERY) {
    const batch = gone.slice(start, start + IDS_PER_QUERY);
    const { nodes } = await context.read<NodesData>(NODES_QUERY, {
      ids: batch.map(({ id }) => id),
    });
    // `nodes` follows the order of `ids`.
    batch.forEach((pr, index) => {
      const node = nodes[index];
      const closed = isNode(node) && mapClosedState(pr, node);
      if (closed) result.pullRequests[pr.id] = closed;
    });
  }
}

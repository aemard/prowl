/**
 * One poll's GitHub reads, in order: each enabled section's search, the open PRs no search found
 * (merged or closed?), then merge facts. One request at a time: concurrent requests trip GitHub's
 * secondary rate limits.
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

export interface FetchOptions {
  /** The last stored snapshot, whose facts and members stand where this poll reads nothing. */
  previous?: PreviousSnapshot | null;
  /** The viewer's discovered teams; null before they are. */
  teams?: Pick<TeamsState, 'teams' | 'error' | 'incomplete'> | null;
  local?: PrLocalState;
  onProgress?: (result: FetchResult, mergePending: string[]) => Promise<void>;
  /** The PRs on screen, whose merge facts are read first. */
  priorityIds?: () => readonly string[];
  /** Tells which PRs got commits since the viewer asked for changes (`addReReviews`). */
  viewerLogin?: string;
}

const IDS_PER_QUERY = 100;

/**
 * Reads every enabled section (its `maxPerSection` most recently updated PRs), dedupes PRs across
 * sections and applies the repo filters.
 *
 * Failures: a section whose search GitHub refuses or gives up on, whose custom query is invalid,
 * or (the team section) that has no `teams`, gets a `sectionErrors` entry; the others still load.
 * Any other failure throws. When no search succeeded, the first search failure throws too (a
 * `server` one first): the poll backs off rather than pass with nothing but errors.
 *
 * Open PRs of `previous` that no section found are read by id. Merged or closed ones stay, in no
 * section, so the diff can tell who merged or closed them; still-open ones are dropped.
 *
 * Merge facts: see `readMergeState`.
 *
 * `onProgress` publishes the list as it goes: after each section while others are still to
 * search (`pendingPublication`), before each merge batch with that batch's ids, and at the end
 * with none. It is awaited, so this call resolves once the last publication is done.
 */
export async function fetchPullRequests(
  client: GitHubClient,
  settings: FetchSettings,
  {
    previous = null,
    teams = null,
    local = { snoozed: {}, muted: {}, seen: {} },
    onProgress,
    priorityIds = () => [],
    viewerLogin,
  }: FetchOptions = {},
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
  const context = new SearchContext(client, settings, { previous, teams, viewerLogin }, result);
  await searchSections(context, onProgress);
  await readGone(context);
  await readMergeState({
    result,
    previous,
    local,
    read: (query, variables) => context.reader.read(query, variables),
    onProgress,
    priorityIds,
    partialErrors: () => context.reader.partial,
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
  const { settings, result, excludedPrs } = context;
  const { previous } = context.options;
  const open = Object.values(previous?.pullRequests ?? {}).filter(
    ({ id, state }) => state === 'open' && !(id in result.pullRequests) && !excludedPrs.has(id),
  );
  return filterByRepo(open, settings);
}

/**
 * The list to publish while sections in `pending` are still to search. No card may leave and come
 * back, and the diff must never take a PR not read yet as gone. So a pending section keeps its
 * cached cards, coverage, error and the scope of its previous search (what its search finds is
 * new to that scope). A searched section keeps the cached cards no search found yet: a later
 * section may find them, or `readGone` tells whether they were merged or closed.
 */
function pendingPublication(context: SearchContext, pending: Set<string>): FetchResult {
  const { result } = context;
  const { previous } = context.options;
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
  const enabled = settings.sections.filter((section) => section.enabled);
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
    const { nodes } = await context.reader.read<NodesData>(NODES_QUERY, {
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

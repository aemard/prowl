/** Section searches: bounded scans, their coverage, and the cached members a cut scan keeps. */
import { t } from '../i18n';
import { sameLogin } from '../login';
import type {
  ErrorKind,
  PullRequest,
  Section,
  SectionCoverage,
  Snapshot,
  TeamsState,
} from '../model';
import type { GitHubClient, PartialError } from './client';
import { GitHubError } from './errors';
import { carriedMergeFacts, isNode } from './fetchMergeState';
import type { FetchResult, FetchSettings } from './fetchPullRequests';
import { mapPullRequest } from './mapPullRequest';
import { SEARCH_QUERY, type SearchData, TEAM_SEARCH_QUERY, withoutStacks } from './queries';
import { parseRateLimit } from './rateLimit';
import { buildSearchQuery, filterByRepo, reReviewQuery, validateCustomQuery } from './search';
import { teamEvidence } from './teamEvidence';

/** A query that already says how GitHub sorts its results. */
const HAS_SORT = /(?:^|[\s(])sort:/i;
/** A search came back with holes where an organization's SAML enforcement refused the token. */
const SAML = /\bSAML\b/i;

/** Search page size: about 4 s on busy organizations, inside GitHub's 10 s execution limit. */
const PAGE_SIZE = 25;
/**
 * Failures about the token, the budget or the connection: the whole poll must back off. A
 * `server` error is usually one heavy search past GitHub's time limit, so it fails that search
 * alone, unless every search failed (`fetchPullRequests`).
 */
const POLL_LEVEL: readonly ErrorKind[] = ['unauthorized', 'rate_limited', 'network'];

/** GitHub refused the query because its stack fields are gone ("Field 'stackEntry' doesn't exist"). */
const missingStacks = (error: unknown) =>
  error instanceof GitHubError &&
  error.kind === 'graphql' &&
  /stackEntry|PullRequestStack/.test(error.message);

export type PreviousSnapshot = Pick<Snapshot, 'pullRequests' | 'mergeStateAt'> & Partial<Snapshot>;

type SearchResult = { prs: PullRequest[]; coverage: SectionCoverage; problems: string[] };

export class SearchContext {
  constructor(
    readonly client: GitHubClient,
    readonly settings: FetchSettings,
    readonly previous: PreviousSnapshot | null,
    readonly teams: Pick<TeamsState, 'teams' | 'error' | 'incomplete'> | null,
    readonly result: FetchResult,
    readonly viewerLogin?: string,
  ) {}
  /** Whether GitHub answered a search of this poll. */
  searched = false;
  private serverError: GitHubError | undefined;
  private failure: GitHubError | undefined;

  private partial: PartialError[] = [];
  private get partialMessages() {
    return this.partial.map(({ message }) => message);
  }
  /** One GraphQL read. Keeps its partial errors for the caller, and the budget it reported. */
  async read<T extends { rateLimit: unknown }>(
    query: string,
    variables: Record<string, unknown>,
  ): Promise<T> {
    this.partial = [];
    const data = await this.client.graphql<T>(query, variables, {
      partial: true,
      onPartialErrors: (errors) => {
        this.partial = errors;
      },
    });
    this.result.rateLimit = parseRateLimit(data.rateLimit) ?? this.result.rateLimit;
    return data;
  }

  /**
   * Pages through `query` until `limit` PRs are kept or the scan budget is spent. A
   * section-level failure on the first page throws; on a later page, the pages read are kept and
   * the coverage is marked partial and stale.
   */
  async search(
    query: string,
    teamSearch = false,
    limit = this.settings.maxPerSection,
  ): Promise<SearchResult> {
    const found = new Map<string, PullRequest>();
    const problems: string[] = [];
    let after: string | null = null;
    let hasMore = false;
    let cut = false;
    let total: number | undefined;
    let examined = 0;
    let pages = 0;
    // Repository filters can reject whole pages: bound the nodes examined and the requests.
    const scanBudget = Math.min(500, Math.max(100, limit * 5));
    do {
      pages++;
      const first = Math.min(PAGE_SIZE, limit - found.size, scanBudget - examined);
      try {
        const { search: page } = await this.searchPage({ query, first, after }, teamSearch);
        this.searched = true;
        examined += first;
        total = page.issueCount;
        for (const pr of this.pagePrs(page, teamSearch)) found.set(pr.id, pr);
        hasMore = page.pageInfo.hasNextPage;
        if (this.partialMessages.length) problems.push(...this.partialMessages);
        const cursor: string | null = page.pageInfo.endCursor;
        if (!hasMore) break;
        if (!cursor || cursor === after) {
          problems.push(t('searchCursorUnavailable'));
          cut = true;
          break;
        }
        after = cursor;
      } catch (error) {
        if (!this.sectionLevel(error)) throw error;
        if (examined === 0) throw error;
        problems.push(error.message);
        cut = true;
        break;
      }
    } while (hasMore && found.size < limit && examined < scanBudget && pages < 20);
    return {
      prs: [...found.values()],
      coverage: {
        hasMore,
        queries: [{ query, cursor: hasMore ? after : null, total }],
        ...(problems.length ? { partial: true } : {}),
        ...(cut ? { stale: true } : {}),
      },
      problems,
    };
  }

  /**
   * One search page. Without its stack fields when GitHub no longer has them, so a change to
   * that recent feature costs the stacks, not the list. ponytail: found again on every poll (one
   * refused request), which also notices when the field is back.
   */
  private async searchPage(
    variables: Record<string, unknown>,
    teams: boolean,
  ): Promise<SearchData> {
    try {
      return await this.searchPageWithTeams(variables, teams);
    } catch (error) {
      if (this.stacksMissing || !missingStacks(error)) throw error;
      this.stacksMissing = true;
      return this.searchPageWithTeams(variables, teams);
    }
  }

  private stacksMissing = false;
  private query(teams: boolean) {
    const query = teams && !this.teamFallback ? TEAM_SEARCH_QUERY : SEARCH_QUERY;
    return this.stacksMissing ? withoutStacks(query) : query;
  }

  /** A team search without its Team fields when the token cannot read them (`read:org`). */
  private async searchPageWithTeams(
    variables: Record<string, unknown>,
    teams: boolean,
  ): Promise<SearchData> {
    try {
      const data = await this.read<SearchData>(this.query(teams), variables);
      if (teams && !data.search && this.partialMessages.length) {
        this.teamFallback = true;
        return this.read<SearchData>(this.query(false), variables);
      }
      return data;
    } catch (error) {
      if (
        !teams ||
        this.teamFallback ||
        missingStacks(error) ||
        !(error instanceof GitHubError) ||
        !['forbidden', 'graphql'].includes(error.kind)
      )
        throw error;
      this.teamFallback = true;
      return this.read<SearchData>(this.query(false), variables);
    }
  }

  private teamFallback = false;
  readonly excludedPrs = new Set<string>();
  private pagePrs(page: SearchData['search'], teamSearch: boolean): PullRequest[] {
    const nodes = (page.nodes ?? []).filter(isNode).filter((node) => {
      if (!teamSearch) return true;
      const evidence = teamEvidence(
        node,
        this.teams,
        this.settings.unfollowedTeams,
        !this.teamFallback && this.partialMessages.length === 0,
      );
      if (evidence.drop) this.excludedPrs.add(node.id);
      else if (evidence.keys.length) this.result.teamRequests[node.id] = evidence.keys;
      return !evidence.drop;
    });
    return filterByRepo(nodes.map(mapPullRequest), this.settings);
  }

  coverageFor = (id: string, coverage: SectionCoverage) => {
    if (coverage.hasMore || coverage.partial || coverage.stale) {
      this.result.sectionCoverage ??= {};
      this.result.sectionCoverage[id] = coverage;
    }
  };
  put = (pr: PullRequest) => {
    const before = this.previous?.pullRequests[pr.id];
    this.result.pullRequests[pr.id] = before ? { ...pr, ...carriedMergeFacts(before, pr) } : pr;
  };
  /**
   * A search cut short or refused cannot tell which PRs left the section, so the section keeps its
   * cached members (up to `maxPerSection`) with their team requests. A copy this poll already
   * loaded wins over the cached one.
   */
  preserve = (section: Section) => {
    const members = new Set(this.result.sections[section.id]);
    const cached = (this.previous?.sections?.[section.id] ?? []).flatMap(
      (id) => this.previous?.pullRequests[id] ?? [],
    );
    for (const pr of filterByRepo(cached, this.settings)) {
      if (section.kind === 'team_review_requested' && this.excludedPrs.has(pr.id)) continue;
      if (members.size >= this.settings.maxPerSection) break;
      members.add(pr.id);
      if (this.result.pullRequests[pr.id]) continue;
      this.result.pullRequests[pr.id] = pr;
      const teams = this.previous?.teamRequests?.[pr.id];
      if (teams) this.result.teamRequests[pr.id] = teams;
    }
    if (members.size) this.result.sections[section.id] = [...members];
  };
  problemText = (problems: string[]) =>
    [...new Set(problems.map((message) => (SAML.test(message) ? t('searchSsoRequired') : message)))]
      .slice(0, 5)
      .join(' ');

  /** A refusal or a timeout that only concerns this search; anything else fails the poll. */
  sectionLevel(error: unknown): error is GitHubError {
    if (!(error instanceof GitHubError) || POLL_LEVEL.includes(error.kind)) return false;
    if (error.kind === 'server') this.serverError ??= error;
    this.failure ??= error;
    return true;
  }

  /**
   * Adds to `page` the PRs that got commits since the viewer asked for changes: GitHub took them
   * off the viewer's requests when they answered. ponytail: reads one page, the most recently
   * updated PRs they reviewed, which is where a push puts them. A failure leaves the section
   * partial, never empty.
   */
  private async addReReviews(page: SearchResult): Promise<void> {
    const { viewerLogin } = this;
    if (!viewerLogin) return;
    try {
      const reviewed = await this.search(reReviewQuery(this.settings), false, PAGE_SIZE);
      const again = reviewed.prs.filter(
        (pr) =>
          pr.reviews.some(
            (review) =>
              review.state === 'changes_requested' &&
              sameLogin(review.author, viewerLogin) &&
              pr.lastCommitAt > review.submittedAt,
          ) &&
          !pr.isDraft &&
          !page.prs.some(({ id }) => id === pr.id),
      );
      page.prs.push(...again.slice(0, this.settings.maxPerSection - page.prs.length));
      page.problems.push(...reviewed.problems);
    } catch (error) {
      if (!this.sectionLevel(error)) throw error;
      page.problems.push(error.message);
      page.coverage = { ...page.coverage, partial: true, stale: true };
    }
  }

  /**
   * Searches one section into `result`, most recently updated first unless its query sorts. An
   * invalid custom query, or a search GitHub refuses or gives up on (`sectionLevel`), sets
   * `sectionErrors` and keeps the cached members. The team section searches even without
   * discovered teams: only complete evidence excludes a PR (`teamEvidence`).
   */
  async searchSection(section: Section): Promise<void> {
    const { id } = section;
    const invalid = section.kind === 'custom' ? validateCustomQuery(section.query ?? '') : [];
    if (invalid.length > 0) {
      this.result.sectionErrors[id] = invalid.join(' ');
      return;
    }
    const built = buildSearchQuery(section, this.settings);
    const query = HAS_SORT.test(built) ? built : `${built} sort:updated-desc`;
    try {
      const page = await this.search(query, section.kind === 'team_review_requested');
      if (section.kind === 'review_requested') await this.addReReviews(page);
      for (const pr of page.prs) this.put(pr);
      this.result.sections[id] = page.prs.map((pr) => pr.id);
      if (page.problems.length) this.result.sectionErrors[id] = this.problemText(page.problems);
      if (page.coverage.stale) this.preserve(section);
      this.coverageFor(id, page.coverage);
    } catch (error) {
      if (!this.sectionLevel(error)) throw error;
      this.result.sectionErrors[id] = error.message;
      this.preserve(section);
      const cached = this.previous?.sectionCoverage?.[id];
      const queries = cached?.queries ?? [];
      this.coverageFor(id, {
        hasMore: cached?.hasMore ?? false,
        partial: true,
        stale: true,
        queries,
      });
    }
  }

  partialErrors = () => this.partial;
  /** No search succeeded and one failed: the poll fails with it, GitHub's own failure first. */
  checkSearches() {
    const failure = this.serverError ?? this.failure;
    if (!this.searched && failure) throw failure;
  }
}

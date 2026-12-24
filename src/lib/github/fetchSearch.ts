/** Section searches: bounded scans, their coverage, and the cached members a cut scan keeps. */
import { t } from '../i18n';
import { sameLogin } from '../login';
import type { ErrorKind, PullRequest, Section, SectionCoverage, Snapshot } from '../model';
import type { GitHubClient } from './client';
import { GitHubError } from './errors';
import { carriedMergeFacts, isNode } from './fetchMergeState';
import type { FetchOptions, FetchResult, FetchSettings } from './fetchPullRequests';
import { mapPullRequest } from './mapPullRequest';
import type { SearchData } from './queries';
import { buildSearchQuery, filterByRepo, reReviewQuery, validateCustomQuery } from './search';
import { SearchReader } from './searchReader';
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

export type PreviousSnapshot = Pick<Snapshot, 'pullRequests' | 'mergeStateAt'> & Partial<Snapshot>;

type SearchResult = { prs: PullRequest[]; coverage: SectionCoverage; problems: string[] };

export class SearchContext {
  constructor(
    client: GitHubClient,
    readonly settings: FetchSettings,
    readonly options: Pick<FetchOptions, 'previous' | 'teams' | 'viewerLogin'>,
    readonly result: FetchResult,
  ) {
    this.reader = new SearchReader(client, result);
  }
  readonly reader: SearchReader;
  /** Whether GitHub answered a search of this poll. */
  searched = false;
  private serverError: GitHubError | undefined;
  private failure: GitHubError | undefined;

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
        const { search: page } = await this.reader.page({ query, first, after }, teamSearch);
        this.searched = true;
        examined += first;
        total = page.issueCount;
        for (const pr of this.pagePrs(page, teamSearch)) found.set(pr.id, pr);
        hasMore = page.pageInfo.hasNextPage;
        problems.push(...this.reader.partial.map(({ message }) => message));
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

  readonly excludedPrs = new Set<string>();
  private pagePrs(page: SearchData['search'], teamSearch: boolean): PullRequest[] {
    const nodes = (page.nodes ?? []).filter(isNode).filter((node) => {
      if (!teamSearch) return true;
      const evidence = teamEvidence(
        node,
        this.options.teams ?? null,
        this.settings.unfollowedTeams,
        this.reader.teamsReadable,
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
    const before = this.options.previous?.pullRequests[pr.id];
    this.result.pullRequests[pr.id] = before ? { ...pr, ...carriedMergeFacts(before, pr) } : pr;
  };
  /**
   * A search cut short or refused cannot tell which PRs left the section, so the section keeps its
   * cached members (up to `maxPerSection`) with their team requests. A copy this poll already
   * loaded wins over the cached one.
   */
  preserve = (section: Section) => {
    const members = new Set(this.result.sections[section.id]);
    const cached = (this.options.previous?.sections?.[section.id] ?? []).flatMap(
      (id) => this.options.previous?.pullRequests[id] ?? [],
    );
    for (const pr of filterByRepo(cached, this.settings)) {
      if (section.kind === 'team_review_requested' && this.excludedPrs.has(pr.id)) continue;
      if (members.size >= this.settings.maxPerSection) break;
      members.add(pr.id);
      if (this.result.pullRequests[pr.id]) continue;
      this.result.pullRequests[pr.id] = pr;
      const teams = this.options.previous?.teamRequests?.[pr.id];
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
   * Adds to `page` the PRs whose head is no longer the commit the viewer asked changes on: GitHub took them
   * off the viewer's requests when they answered. ponytail: reads one page, the most recently
   * updated PRs they reviewed, which is where a push puts them. A failure leaves the section
   * partial, never empty.
   */
  private async addReReviews(page: SearchResult): Promise<void> {
    const { viewerLogin } = this.options;
    if (!viewerLogin) return;
    try {
      const reviewed = await this.search(reReviewQuery(this.settings), false, PAGE_SIZE);
      const again = reviewed.prs.filter(
        (pr) =>
          pr.reviews.some(
            (review) =>
              review.state === 'changes_requested' &&
              sameLogin(review.author, viewerLogin) &&
              !!review.commitSha &&
              review.commitSha !== pr.headSha,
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
      const cached = this.options.previous?.sectionCoverage?.[id];
      const queries = cached?.queries ?? [];
      this.coverageFor(id, {
        hasMore: cached?.hasMore ?? false,
        partial: true,
        stale: true,
        queries,
      });
    }
  }

  /** No search succeeded and one failed: the poll fails with it, GitHub's own failure first. */
  checkSearches() {
    const failure = this.serverError ?? this.failure;
    if (!this.searched && failure) throw failure;
  }
}

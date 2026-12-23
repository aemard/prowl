/** One poll's GraphQL reads, and search pages that do without what GitHub refuses. */
import type { GitHubClient, PartialError } from './client';
import { GitHubError } from './errors';
import type { FetchResult } from './fetchPullRequests';
import { SEARCH_QUERY, type SearchData, TEAM_SEARCH_QUERY, withoutStacks } from './queries';
import { parseRateLimit } from './rateLimit';

/** GitHub refused the query because its stack fields are gone ("Field 'stackEntry' doesn't exist"). */
const missingStacks = (error: unknown) =>
  error instanceof GitHubError &&
  error.kind === 'graphql' &&
  /stackEntry|PullRequestStack/.test(error.message);

export class SearchReader {
  constructor(
    private readonly client: GitHubClient,
    /** Gets the budget of each response. */
    private readonly result: Pick<FetchResult, 'rateLimit'>,
  ) {}

  /** The partial errors of the last read. */
  partial: readonly PartialError[] = [];
  private stacksMissing = false;
  private teamFallback = false;

  /** Whether the last team page names every team, so its evidence is complete. */
  get teamsReadable() {
    return !this.teamFallback && this.partial.length === 0;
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
   * One search page. Without its stack fields when GitHub no longer has them, so a change to
   * that recent feature costs the stacks, not the list. ponytail: found again on every poll (one
   * refused request), which also notices when the field is back.
   */
  async page(variables: Record<string, unknown>, teams: boolean): Promise<SearchData> {
    try {
      return await this.searchPageWithTeams(variables, teams);
    } catch (error) {
      if (this.stacksMissing || !missingStacks(error)) throw error;
      this.stacksMissing = true;
      return this.searchPageWithTeams(variables, teams);
    }
  }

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
      if (teams && !data.search && this.partial.length) {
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
}

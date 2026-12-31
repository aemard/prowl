/**
 * Pure logic of the pull request list: quick filter, sort order, repositories, PRs set aside
 * (snoozed, inactive).
 */
import type { PrLocalState, PullRequest, SortOrder } from '../../lib/model';
import { isSnoozed } from '../../lib/storage/prLocal';

/** A pasted link to a PR, whatever page of it (`/files`, a comment). */
const PR_LINK = /^https?:\/\/\S+\/pull\/\d+(?!\d)/;

/**
 * Keeps the PRs matching every word of `query` (case-insensitive) in the repository, number,
 * title, author or a label name. A PR's link and its branch match whole: part of them, like
 * "pull" or "feature", would keep nearly everything for a reason no card shows. An empty query
 * keeps everything.
 */
export function filterPullRequests(prs: PullRequest[], query: string): PullRequest[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return prs;
  return prs.filter((pr) => {
    const haystack = [
      `${pr.repo.nameWithOwner}#${pr.number}`,
      pr.title,
      pr.author ? `@${pr.author.login}` : '',
      ...pr.labels.map((label) => label.name),
    ]
      .join('\n')
      .toLowerCase();
    const branch = pr.headRefName.toLowerCase();
    return words.every((word) => {
      const link = PR_LINK.exec(word)?.[0];
      return link ? link === pr.url.toLowerCase() : word === branch || haystack.includes(word);
    });
  });
}

const newest = (key: 'updatedAt' | 'createdAt') => (a: PullRequest, b: PullRequest) =>
  Date.parse(b[key]) - Date.parse(a[key]);

/** A sorted copy: newest activity or creation first, or by repository then newest activity. */
export function sortPullRequests(prs: PullRequest[], order: SortOrder): PullRequest[] {
  const compare =
    order === 'repo'
      ? (a: PullRequest, b: PullRequest) =>
          a.repo.nameWithOwner.localeCompare(b.repo.nameWithOwner) || newest('updatedAt')(a, b)
      : newest(order === 'created' ? 'createdAt' : 'updatedAt');
  return [...prs].sort(compare);
}

/** The PRs of one repository in a grouped list. */
export interface RepoGroup {
  /** `owner/name`. */
  repo: string;
  prs: PullRequest[];
}

/**
 * Groups already filtered and sorted PRs by repository. A group sits where its first PR does,
 * so the groups follow the sort order (alphabetical for `repo`, which sorts by name first) and
 * the PRs inside a group keep theirs.
 */
export function groupByRepo(prs: PullRequest[]): RepoGroup[] {
  const groups = new Map<string, RepoGroup>();
  for (const pr of prs) {
    const repo = pr.repo.nameWithOwner;
    const group = groups.get(repo) ?? { repo, prs: [] };
    group.prs.push(pr);
    groups.set(repo, group);
  }
  return [...groups.values()];
}

/** The PRs of one section, split the way the list shows them. Each part keeps the given order. */
export interface SectionParts {
  /** Cards, and the section's count. */
  shown: PullRequest[];
  /** Behind "No activity for N days (N)": idle for `afterDays`, not needing the viewer. */
  inactive: PullRequest[];
  /** Behind "Snoozed (N)". */
  snoozed: PullRequest[];
}

/** When a PR counts as inactive (`splitSection`). */
export interface InactiveRule {
  /** `Settings.foldInactiveAfterDays`; 0 folds nothing. */
  afterDays: number;
  /** The PRs that need the viewer (`needsYouIds`): they never fold. */
  needsYou: ReadonlySet<string>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const openStack = (pr: PullRequest) => (pr.state === 'open' ? pr.stack?.id : undefined);

/**
 * Sets aside the snoozed PRs, then the inactive ones: no activity on GitHub (`updatedAt`: a push,
 * a comment, a review) for `afterDays` and not needing the viewer, so the badge never counts one
 * out of sight. Snoozed wins over inactive. A stack's open members fold only together: one active
 * member keeps the others in the list with it.
 */
export function splitSection(
  prs: PullRequest[],
  local: PrLocalState,
  now: number,
  rule: InactiveRule,
): SectionParts {
  const idle = (pr: PullRequest) =>
    rule.afterDays > 0 &&
    !rule.needsYou.has(pr.id) &&
    now - Date.parse(pr.updatedAt) >= rule.afterDays * DAY_MS;
  const awake = prs.filter((pr) => !isSnoozed(local, pr.id, now));
  const activeStacks = new Set(awake.filter((pr) => !idle(pr)).map(openStack));
  const folds = (pr: PullRequest) => {
    const stack = openStack(pr);
    return idle(pr) && !(stack && activeStacks.has(stack));
  };
  return {
    shown: awake.filter((pr) => !folds(pr)),
    inactive: awake.filter(folds),
    snoozed: prs.filter((pr) => isSnoozed(local, pr.id, now)),
  };
}

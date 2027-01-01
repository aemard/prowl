/**
 * The checks of a pull request's head commit in full, read on demand by the full page: which
 * workflow each belongs to, its steps, how long they took and what it reported.
 */
import { t } from '../i18n';
import type { CheckItem, CheckItemState } from '../model';
import type { GitHubClient } from './client';
import type { CheckRunNode, StatusContextNode } from './detailQuery';
import { GitHubError } from './errors';
import { BUCKET, present } from './mapPullRequest';
import { mapContext } from './mapPullRequestDetail';
import type { Nodes } from './queries';
import { RATE_LIMIT_FIELDS } from './rateLimit';

export const CHECKS_QUERY = /* GraphQL */ `
query ProwlChecks($id: ID!, $after: String) {
  node(id: $id) {
    ... on PullRequest {
      commits(last: 1) {
        nodes {
          commit {
            statusCheckRollup {
              contexts(first: 50, after: $after) {
                pageInfo { hasNextPage endCursor }
                nodes {
                  __typename
                  ... on CheckRun {
                    id name status conclusion detailsUrl url isRequired(pullRequestId: $id)
                    startedAt completedAt title
                    checkSuite { app { name } workflowRun { workflow { name } } }
                    steps(first: 50) { nodes { name status conclusion startedAt completedAt } }
                    annotations(first: 10) { nodes { path message annotationLevel location { start { line } } } }
                  }
                  ... on StatusContext { id context state targetUrl description isRequired(pullRequestId: $id) }
                }
              }
            }
          }
        }
      }
    }
  }
  ${RATE_LIMIT_FIELDS}
}`;

interface Timed {
  startedAt: string | null;
  completedAt: string | null;
}
export interface FullCheckRunNode extends CheckRunNode, Timed {
  id: string;
  title: string | null;
  checkSuite: {
    app: { name: string } | null;
    workflowRun: { workflow: { name: string } } | null;
  } | null;
  steps: Nodes<{ name: string; status: string; conclusion: string | null } & Timed> | null;
  annotations: Nodes<{
    path: string;
    message: string;
    /** `FAILURE`, `WARNING` or `NOTICE`. */
    annotationLevel: string | null;
    location: { start: { line: number } } | null;
  }> | null;
}
export interface FullStatusNode extends StatusContextNode {
  id: string;
  description: string | null;
}
export interface ChecksData {
  node: {
    commits?: Nodes<{
      commit: {
        statusCheckRollup: {
          contexts: Nodes<FullCheckRunNode | FullStatusNode> & {
            pageInfo: { hasNextPage: boolean; endCursor: string | null };
          };
        } | null;
      };
    }> | null;
  } | null;
}

export interface CheckStep {
  name: string;
  state: CheckItemState;
  /** Absent until it ends. */
  ms?: number;
}
export interface FullCheck extends CheckItem, CheckStep {
  id: string;
  /** What it said of its result, in one line. */
  title: string;
  steps: CheckStep[];
  /** Errors and warnings; `at` is the file and line, when it is about one. */
  reports: { at?: string; message: string; isError: boolean }[];
}
export interface CheckGroup {
  /** The workflow, or the app that reports the checks; empty for commit statuses. */
  name: string;
  checks: FullCheck[];
}

/** ponytail: 250 checks; the page links to GitHub for the rest. */
const MAX_PAGES = 5;

function msOf({ startedAt, completedAt }: Timed): number | undefined {
  const ms = Date.parse(completedAt ?? '') - Date.parse(startedAt ?? '');
  return ms >= 0 ? ms : undefined;
}

function mapCheck(node: FullCheckRunNode | FullStatusNode): FullCheck {
  const item = { ...mapContext(node), id: node.id };
  if (node.__typename === 'StatusContext')
    return { ...item, title: node.description ?? '', steps: [], reports: [] };
  return {
    ...item,
    ms: msOf(node),
    title: node.title ?? '',
    steps: present(node.steps).map((step) => ({
      name: step.name,
      state: BUCKET[step.conclusion ?? step.status] ?? 'neutral',
      ms: msOf(step),
    })),
    reports: present(node.annotations).map(({ path, message, annotationLevel, location }) => ({
      // Actions gives `.github` for what is about the job rather than a file.
      at: path === '.github' ? undefined : [path, location?.start.line].filter(Boolean).join(':'),
      message,
      isError: annotationLevel === 'FAILURE',
    })),
  };
}

const failed = ({ checks }: CheckGroup) => checks.some(({ state }) => state === 'failed');

/** The checks by workflow, those with a failure first; GitHub's order otherwise. */
export async function fetchChecks(
  client: GitHubClient,
  id: string,
): Promise<{ groups: CheckGroup[]; complete: boolean }> {
  const groups = new Map<string, FullCheck[]>();
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data: ChecksData = await client.graphql<ChecksData>(
      CHECKS_QUERY,
      { id, after },
      { partial: true },
    );
    if (!data.node?.commits) throw new GitHubError('not_found', t('thisPullRequestIsNotAvailable'));
    const contexts = present(data.node.commits)[0]?.commit.statusCheckRollup?.contexts;
    for (const node of present(contexts ?? null)) {
      const suite = node.__typename === 'CheckRun' ? node.checkSuite : null;
      const name = suite?.workflowRun?.workflow.name ?? suite?.app?.name ?? '';
      groups.set(name, [...(groups.get(name) ?? []), mapCheck(node)]);
    }
    after = contexts?.pageInfo.hasNextPage ? contexts.pageInfo.endCursor : null;
    if (!after) break;
  }
  return {
    groups: [...groups]
      .map(([name, checks]) => ({ name, checks }))
      .sort((a, b) => Number(failed(b)) - Number(failed(a))),
    complete: !after,
  };
}

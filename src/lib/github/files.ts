/**
 * The changes of one pull request, file by file, read on demand by the full page, and comments
 * on their lines. REST for both: GraphQL has neither the patch nor a comment outside a review.
 */
import { t } from '../i18n';
import type { DiffSide, PullRequest } from '../model';
import type { GitHubClient } from './client';
import { GitHubError } from './errors';
import { RATE_LIMIT_FIELDS } from './rateLimit';
import { messageOf } from './reviewActions';

/** One row of a file's diff; `before` and `after` are its line numbers on each side. */
export interface DiffRow {
  kind: 'hunk' | 'add' | 'del' | 'same';
  before?: number;
  after?: number;
  text: string;
}

/** A file a pull request changes. */
export interface ChangedFile {
  path: string;
  /** Before a rename. */
  previousPath?: string;
  /** Absent when it was only edited. */
  status?: 'added' | 'removed' | 'renamed';
  additions: number;
  deletions: number;
  /** Empty when GitHub gives no text diff: a binary file, or one too large. */
  rows: DiffRow[];
}

export interface FileNode {
  filename: string;
  status?: string;
  previous_filename?: string;
  additions: number;
  deletions: number;
  /** Left out for binary files and very large diffs. */
  patch?: string;
  contents_url?: string;
}

const PER_PAGE = 100;
/** ponytail: a thousand files at most; the page links to GitHub for the rest. */
const MAX_PAGES = 10;

export const VIEWED_QUERY = /* GraphQL */ `
query ProwlViewedFiles($id: ID!, $after: String) {
  node(id: $id) {
    ... on PullRequest {
      files(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { path viewerViewedState }
      }
    }
  }
  ${RATE_LIMIT_FIELDS}
}`;

const viewedMutation = (name: string, field: string) => /* GraphQL */ `
mutation ${name}($id: ID!, $path: String!) {
  ${field}(input: { pullRequestId: $id, path: $path }) { pullRequest { id } }
}`;
export const MARK_VIEWED_MUTATION = viewedMutation('ProwlMarkViewed', 'markFileAsViewed');
export const UNMARK_VIEWED_MUTATION = viewedMutation('ProwlUnmarkViewed', 'unmarkFileAsViewed');

const pullPath = ({ repo, number }: PullRequest) =>
  `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}/pulls/${number}`;

/** The rows of a unified patch, each with its line number before and after the change. */
export function parsePatch(patch: string): DiffRow[] {
  let before = 0;
  let after = 0;
  return patch.split('\n').flatMap((line): DiffRow[] => {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
    if (hunk) {
      before = Number(hunk[1]);
      after = Number(hunk[2]);
      return [{ kind: 'hunk', text: hunk[3] ?? '' }];
    }
    const text = line.slice(1);
    if (line[0] === '+') return [{ kind: 'add', after: after++, text }];
    if (line[0] === '-') return [{ kind: 'del', before: before++, text }];
    // "\ No newline at end of file" is about the line above, not a line.
    if (line[0] !== ' ') return [];
    return [{ kind: 'same', before: before++, after: after++, text }];
  });
}

const STATUSES = ['added', 'removed', 'renamed'] as const;

export const filesOf = (nodes: FileNode[]): ChangedFile[] =>
  nodes.map((node) => ({
    path: node.filename,
    previousPath: node.previous_filename,
    status: STATUSES.find((status) => status === node.status),
    additions: node.additions,
    deletions: node.deletions,
    rows: parsePatch(node.patch ?? ''),
  }));

/** What the files were read at: GitHub's head then, which may be newer than the list's. */
export interface Changes {
  files: ChangedFile[];
  /** False when GitHub has more files than Prowl reads. */
  complete: boolean;
  sha: string;
}

export async function fetchChanges(client: GitHubClient, pr: PullRequest): Promise<Changes> {
  const nodes: FileNode[] = [];
  let complete = false;
  for (let page = 1; page <= MAX_PAGES && !complete; page++) {
    const path = `${pullPath(pr)}/files?per_page=${PER_PAGE}&page=${page}`;
    const read = await client.rest<FileNode[]>('GET', path);
    if (!Array.isArray(read)) throw new GitHubError('server', t('githubReturnedNoData'));
    nodes.push(...read);
    complete = read.length < PER_PAGE;
  }
  // A removed file links to the base commit, where it still is.
  const kept = nodes.find(({ status }) => status !== 'removed');
  const sha = /[?&]ref=([0-9a-f]{40})\b/.exec(kept?.contents_url ?? '')?.[1];
  return {
    files: filesOf(nodes),
    complete,
    sha: sha ?? pr.headSha,
  };
}

/** The lines of a file at `sha`, for what the diff leaves out. */
export async function fetchLines(
  client: GitHubClient,
  { repo }: PullRequest,
  path: string,
  sha: string,
): Promise<string[]> {
  const where = [repo.owner, repo.name, 'contents', ...path.split('/')];
  const file = await client.rest<{ content?: string; encoding?: string }>(
    'GET',
    `/repos/${where.map(encodeURIComponent).join('/')}?ref=${sha}`,
  );
  // GitHub leaves the content out past 1 MB.
  if (file.encoding !== 'base64' || !file.content)
    throw new GitHubError('server', t('githubReturnedNoData'));
  const bytes = Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes).replace(/\n$/, '').split('\n');
}

interface ViewedData {
  node: {
    files?: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: ({ path: string; viewerViewedState: string } | null)[] | null;
    } | null;
  } | null;
}

/** The paths of the files the signed-in person marked as viewed, on GitHub or here. */
export async function fetchViewed(client: GitHubClient, id: string): Promise<Set<string>> {
  const viewed = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data: ViewedData = await client.graphql<ViewedData>(VIEWED_QUERY, { id, after });
    const files = data.node?.files;
    for (const node of files?.nodes ?? [])
      if (node?.viewerViewedState === 'VIEWED') viewed.add(node.path);
    after = files?.pageInfo.hasNextPage ? files.pageInfo.endCursor : null;
    if (!after) break;
  }
  return viewed;
}

/** Marks a file as viewed, or not, for the signed-in person: GitHub's own page shows it too. */
export async function markViewed(client: GitHubClient, id: string, path: string, viewed: boolean) {
  await client.graphql(viewed ? MARK_VIEWED_MUTATION : UNMARK_VIEWED_MUTATION, { id, path });
}

/** Where a comment goes: a line, or the lines from `startLine` to it. */
export interface DiffPlace {
  path: string;
  side: DiffSide;
  line: number;
  startLine?: number;
  startSide?: DiffSide;
}

/** Starts a conversation on lines of the diff read at `sha`, published at once. */
export async function commentOnLine(
  client: GitHubClient,
  pr: PullRequest,
  sha: string,
  { startLine, startSide, ...place }: DiffPlace,
  body: string,
): Promise<void> {
  const data = await client.rest<{ id?: number } | undefined>('POST', `${pullPath(pr)}/comments`, {
    ...place,
    start_line: startLine,
    start_side: startSide,
    commit_id: sha,
    body: messageOf(body),
  });
  if (!data?.id) throw new GitHubError('server', t('githubDidNotConfirmTheComment'));
}

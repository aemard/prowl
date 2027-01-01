/**
 * The changes of one pull request, file by file, read on demand by the full page, and comments
 * on their lines. GraphQL has neither the patch nor a comment that is not part of a review.
 */
import { t } from '../i18n';
import type { DiffSide, PullRequest } from '../model';
import type { GitHubClient } from './client';
import { GitHubError } from './errors';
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
  additions: number;
  deletions: number;
  /** Empty when GitHub gives no text diff: a binary file, or one too large. */
  rows: DiffRow[];
}

interface FileNode {
  filename: string;
  previous_filename?: string;
  additions: number;
  deletions: number;
  /** Left out for binary files and very large diffs. */
  patch?: string;
  contents_url?: string;
}

/** ponytail: one page of files; the panel links to GitHub for the rest. */
const PER_PAGE = 100;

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

/** What the files were read at: GitHub's head then, which may be newer than the list's. */
export interface Changes {
  files: ChangedFile[];
  /** False when GitHub has more files than Prowl reads. */
  complete: boolean;
  sha: string;
}

export async function fetchChanges(client: GitHubClient, pr: PullRequest): Promise<Changes> {
  const nodes = await client.rest<FileNode[]>('GET', `${pullPath(pr)}/files?per_page=${PER_PAGE}`);
  if (!Array.isArray(nodes)) throw new GitHubError('server', t('githubReturnedNoData'));
  const sha = /[?&]ref=([0-9a-f]{40})\b/.exec(nodes[0]?.contents_url ?? '')?.[1];
  return {
    files: nodes.map((node) => ({
      path: node.filename,
      previousPath: node.previous_filename,
      additions: node.additions,
      deletions: node.deletions,
      rows: parsePatch(node.patch ?? ''),
    })),
    complete: nodes.length < PER_PAGE,
    sha: sha ?? pr.headSha,
  };
}

/** Starts a conversation on one line of the diff read at `sha`, published at once. */
export async function commentOnLine(
  client: GitHubClient,
  pr: PullRequest,
  at: { sha: string; path: string; side: DiffSide; line: number },
  body: string,
): Promise<void> {
  const { sha: commit_id, ...place } = at;
  const data = await client.rest<{ id?: number } | undefined>('POST', `${pullPath(pr)}/comments`, {
    ...place,
    commit_id,
    body: messageOf(body),
  });
  if (!data?.id) throw new GitHubError('server', t('githubDidNotConfirmTheComment'));
}

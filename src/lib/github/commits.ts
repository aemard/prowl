/** Parts of a pull request's changes: one commit, or what came since one's own last review. */
import type { PullRequest } from '../model';
import type { GitHubClient } from './client';
import { type ChangedFile, type FileNode, filesOf } from './files';
import { RATE_LIMIT_FIELDS } from './rateLimit';

export const COMMITS_QUERY = /* GraphQL */ `
query ProwlCommits($id: ID!) {
  node(id: $id) {
    ... on PullRequest {
      commits(last: 100) { nodes { commit { oid messageHeadline } } }
      viewerLatestReview { commit { oid } }
    }
  }
  ${RATE_LIMIT_FIELDS}
}`;

interface CommitsData {
  node: {
    commits?: { nodes: ({ commit: { oid: string; messageHeadline: string } } | null)[] | null };
    viewerLatestReview?: { commit: { oid: string } | null } | null;
  } | null;
}

export interface Commits {
  /** Oldest first. */
  commits: { sha: string; title: string }[];
  /** The commit the signed-in person last reviewed. */
  reviewed?: string;
}

export async function fetchCommits(client: GitHubClient, id: string): Promise<Commits> {
  const { node } = await client.graphql<CommitsData>(COMMITS_QUERY, { id }, { partial: true });
  return {
    commits: (node?.commits?.nodes ?? []).flatMap((entry) =>
      entry ? [{ sha: entry.commit.oid, title: entry.commit.messageHeadline }] : [],
    ),
    reviewed: node?.viewerLatestReview?.commit?.oid,
  };
}

/** What GitHub compares: `commits/<sha>` or `compare/<sha>...<sha>`. Its answer never changes. */
export type PartPath = `commits/${string}` | `compare/${string}...${string}`;

/** ponytail: GitHub gives 300 files here; the page says so and links to it for the rest. */
const MAX_FILES = 300;

export async function fetchPart(
  client: GitHubClient,
  { repo }: PullRequest,
  part: PartPath,
): Promise<{ files: ChangedFile[]; complete: boolean }> {
  const base = `/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}`;
  const { files = [] } = await client.rest<{ files?: FileNode[] }>('GET', `${base}/${part}`);
  return { files: filesOf(files), complete: files.length < MAX_FILES };
}

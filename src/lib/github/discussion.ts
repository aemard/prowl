/**
 * A pull request's description and conversation, read on demand by the full page. As GitHub's
 * sanitized HTML: `GitHubHtml` builds elements from it, it never reaches the page as markup.
 */
import { t } from '../i18n';
import type { GitHubClient } from './client';
import { GitHubError } from './errors';
import { isBot } from './mapPullRequest';
import type { TypedLogin } from './queries';
import { RATE_LIMIT_FIELDS } from './rateLimit';

export const DISCUSSION_QUERY = /* GraphQL */ `
query ProwlDiscussion($id: ID!) {
  node(id: $id) {
    ... on PullRequest {
      bodyHTML
      comments(last: 50) { totalCount nodes { author { __typename login } bodyHTML createdAt url } }
      reviews(last: 50) { totalCount nodes { author { __typename login } bodyHTML createdAt url } }
    }
  }
  ${RATE_LIMIT_FIELDS}
}`;

interface MessageNode {
  author: TypedLogin | null;
  bodyHTML: string;
  createdAt: string;
  url: string;
}
interface Messages {
  totalCount: number;
  nodes: (MessageNode | null)[] | null;
}
interface DiscussionData {
  node: { bodyHTML?: string; comments?: Messages | null; reviews?: Messages | null } | null;
}

export interface Discussion {
  /** Empty when there is none. */
  description: string;
  /** Comments and review messages, oldest first. */
  messages: { author: string; isBot: boolean; html: string; createdAt: string; url: string }[];
  /** False when GitHub has older ones. */
  complete: boolean;
}

export async function fetchDiscussion(client: GitHubClient, id: string): Promise<Discussion> {
  const { node } = await client.graphql<DiscussionData>(
    DISCUSSION_QUERY,
    { id },
    { partial: true },
  );
  if (node?.bodyHTML === undefined)
    throw new GitHubError('not_found', t('thisPullRequestIsNotAvailable'));
  const lists = [node.comments, node.reviews];
  return {
    description: node.bodyHTML,
    messages: lists
      .flatMap((list) => list?.nodes ?? [])
      // A review without a message says nothing that the list of reviewers does not.
      .flatMap((m) =>
        m?.bodyHTML.trim()
          ? [
              {
                author: m.author?.login ?? 'ghost',
                isBot: m.author !== null && isBot(m.author),
                html: m.bodyHTML,
                createdAt: m.createdAt,
                url: m.url,
              },
            ]
          : [],
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    complete: lists.every((list) => list && list.totalCount <= (list.nodes?.length ?? 0)),
  };
}

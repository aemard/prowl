/**
 * The review being written on the full page: comments on the diff that wait here, in memory, and
 * go to GitHub together, with the verdict. Nothing is left pending there meanwhile.
 */
import { effect, signal } from '@preact/signals';
import type { GitHubClient } from '../../lib/github/client';
import type { QueuedComment } from '../../lib/github/reviewActions';
import type { PullRequest } from '../../lib/model';
import { changes } from './changes';
import { isFullPage } from './fullPage';
import { runPrAction } from './prActions';
import { hasDrafts } from './reviewDrafts';
import { loadThreads } from './reviewThreads';
import { onLoginChange } from './store';

interface QueuedReview {
  /** The commit whose lines the comments are on: the review is about that one. */
  sha: string;
  comments: readonly QueuedComment[];
}

/** PR id -> its comments that wait. */
export const queuedReviews = signal<Readonly<Record<string, QueuedReview>>>({});

onLoginChange(() => {
  queuedReviews.value = {};
});

/** Chrome asks before the tab closes on text not sent; the side panel closes without asking. */
const askFirst = (event: Event) => event.preventDefault();
effect(() => {
  const waiting = Object.values(queuedReviews.value).some(({ comments }) => comments.length > 0);
  if (waiting || (isFullPage && hasDrafts())) window.addEventListener('beforeunload', askFirst);
  else window.removeEventListener('beforeunload', askFirst);
});

export function queueComment(prId: string, sha: string, comment: QueuedComment): void {
  const comments = [...(queuedReviews.value[prId]?.comments ?? []), comment];
  queuedReviews.value = { ...queuedReviews.value, [prId]: { sha, comments } };
}

export function dropQueued(prId: string, dropped: readonly QueuedComment[]): void {
  const { [prId]: queue, ...others } = queuedReviews.value;
  const comments = queue?.comments.filter((comment) => !dropped.includes(comment)) ?? [];
  queuedReviews.value =
    queue && comments.length > 0 ? { ...others, [prId]: { ...queue, comments } } : others;
}

/**
 * `runPrAction` for a review: it takes the comments that wait along, and the commit they are on;
 * else the one whose changes were read here, which a push may have left behind since.
 */
export async function sendReview(
  pr: PullRequest,
  name: string,
  done: string,
  send: (
    client: GitHubClient,
    sha: string,
    comments?: readonly QueuedComment[],
  ) => Promise<unknown>,
  onError?: (message: string) => unknown,
): Promise<boolean> {
  const queue = queuedReviews.value[pr.id];
  const seen = queue?.sha ?? changes.value[pr.id]?.sha ?? pr.headSha;
  const sent = await runPrAction(
    pr,
    name,
    done,
    (client) => send(client, seen, queue?.comments),
    onError,
  );
  if (sent && queue) {
    dropQueued(pr.id, queue.comments);
    await loadThreads(pr);
  }
  return sent;
}

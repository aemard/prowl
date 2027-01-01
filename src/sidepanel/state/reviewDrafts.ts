import { computed, effect, signal } from '@preact/signals';
import type { PullRequest } from '../../lib/model';
import { auth } from './store';

/** What `ReviewDialog` asks a message for. */
export type Written = 'request_changes' | 'comment';

/** A review message, a comment, the reply to one conversation (by thread id), or a new one on a line. */
export type ReviewDraftKind = Written | `reply:${string}` | `line:${string}`;

/** In-memory drafts outlive card/view mounts, and never leave the current panel session. */
export const reviewDrafts = signal<Record<string, Partial<Record<ReviewDraftKind, string>>>>({});

/** The message being written, and the pull request it is for; undefined while there is none. */
export const writing = signal<{ pr: PullRequest; kind: Written } | undefined>(undefined);

const account = computed(() => auth.value?.viewer.login.toLowerCase());
effect(() => {
  void account.value;
  reviewDrafts.value = {};
  writing.value = undefined;
});

export function setReviewDraft(id: string, kind: ReviewDraftKind, text: string): void {
  reviewDrafts.value = {
    ...reviewDrafts.value,
    [id]: { ...reviewDrafts.value[id], [kind]: text },
  };
}

/**
 * Reactions changed from here. What was read stays as it is (GitHub may not count a reaction as an
 * update, so nothing reads it again): this holds the newer ones, until a later read replaces it.
 */
import { signal } from '@preact/signals';
import { env } from '../../lib/env';
import { createGitHubClient } from '../../lib/github/client';
import { GitHubError } from '../../lib/github/errors';
import { setReaction } from '../../lib/github/reactions';
import { t } from '../../lib/i18n';
import { sameSignIn } from '../../lib/login';
import type { Reactable, Reaction, ReactionContent } from '../../lib/model';
import { showToast } from '../components/ui/Toast';
import { auth, onAccountChange } from './store';

/** By the object that was read: another read makes another one. */
const changed = signal<ReadonlyMap<Reactable, Reaction[]>>(new Map());
/** What a request is on its way for: a second click waits for the first one's answer. */
const busy = new Set<string>();

onAccountChange(() => {
  changed.value = new Map();
});

export const currentReactions = (to: Reactable): Reaction[] =>
  changed.value.get(to) ?? to.reactions;

const keep = (to: Reactable, reactions: Reaction[]) => {
  changed.value = new Map(changed.value).set(to, reactions);
};

/** The reactions once the viewer's `content` is added, or taken back if it was there. */
function toggled(reactions: Reaction[], content: ReactionContent): Reaction[] {
  if (!reactions.some((reaction) => reaction.content === content))
    return [...reactions, { content, count: 1, mine: true }];
  return reactions.flatMap((reaction) => {
    if (reaction.content !== content) return [reaction];
    const count = reaction.count + (reaction.mine ? -1 : 1);
    return count > 0 ? [{ content, count, mine: !reaction.mine }] : [];
  });
}

/** Shown at once; put back, with GitHub's reason, when it refuses. */
export async function toggleReaction(to: Reactable, content: ReactionContent): Promise<void> {
  const session = auth.value;
  if (!session || busy.has(to.id)) return;
  busy.add(to.id);
  const before = currentReactions(to);
  const after = toggled(before, content);
  keep(to, after);
  const on = after.some((reaction) => reaction.content === content && reaction.mine);
  try {
    const client = createGitHubClient({ token: session.token, apiUrl: env.apiUrl });
    const now = await setReaction(client, to.id, content, on);
    if (sameSignIn(auth.value, session)) keep(to, now);
  } catch (error) {
    if (!sameSignIn(auth.value, session)) return;
    keep(to, before);
    const reason = error instanceof GitHubError ? error.message : t('somethingWentWrong');
    showToast({ message: t('failed3', t('addReaction'), reason), tone: 'danger' });
  } finally {
    busy.delete(to.id);
  }
}

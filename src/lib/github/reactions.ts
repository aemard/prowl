/** Emoji reactions to a description, a comment or a review: read with it, added and taken back. */
import { t } from '../i18n';
import type { Reactable, Reaction, ReactionContent } from '../model';
import type { GitHubClient } from './client';
import { GitHubError } from './errors';

const GROUPS = 'reactionGroups { content viewerHasReacted reactors { totalCount } }';

/** What to ask of anything one can react to, for `reactableOf`. */
export const REACTABLE_FIELDS = `id viewerCanReact ${GROUPS}`;

const mutation = (name: string, field: string) => /* GraphQL */ `
mutation ${name}($id: ID!, $content: ReactionContent!) {
  ${field}(input: { subjectId: $id, content: $content }) { ${GROUPS} }
}`;
export const REACT_MUTATION = mutation('ProwlReact', 'addReaction');
export const UNREACT_MUTATION = mutation('ProwlUnreact', 'removeReaction');

type Groups =
  | {
      content: ReactionContent;
      viewerHasReacted: boolean;
      reactors: { totalCount: number };
    }[]
  | null;
export interface ReactableNode {
  id?: string;
  viewerCanReact?: boolean;
  reactionGroups?: Groups;
}

/** GitHub lists every reaction there is, in its order: only those someone used are kept. */
const reactionsOf = (groups: Groups | undefined): Reaction[] =>
  (groups ?? []).flatMap(({ content, viewerHasReacted, reactors }) =>
    reactors.totalCount > 0
      ? [{ content, mine: viewerHasReacted, count: reactors.totalCount }]
      : [],
  );

/** Nothing when GitHub did not say what it is: one cannot react to it then. */
export const reactableOf = (node: ReactableNode): Reactable | undefined =>
  node.id
    ? {
        id: node.id,
        canReact: node.viewerCanReact ?? false,
        reactions: reactionsOf(node.reactionGroups),
      }
    : undefined;

/** Adds the viewer's reaction, or takes it back; resolves to those there are then. */
export async function setReaction(
  client: GitHubClient,
  id: string,
  content: ReactionContent,
  on: boolean,
): Promise<Reaction[]> {
  const data = await client.graphql<
    Partial<Record<'addReaction' | 'removeReaction', { reactionGroups: Groups } | null>>
  >(on ? REACT_MUTATION : UNREACT_MUTATION, { id, content });
  const groups = (on ? data.addReaction : data.removeReaction)?.reactionGroups;
  if (!groups) throw new GitHubError('server', t('somethingWentWrong'));
  return reactionsOf(groups);
}

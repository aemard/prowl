import type { FullPullRequestNode } from './github';

type StackNode = Pick<FullPullRequestNode, 'id' | 'headRefOid' | 'state' | 'stackEntry'>;

/**
 * The `data` of `ProwlStackHeads`: the heads of `ids` and the entries of `top`'s stack, from the
 * matching `nodes` (GitHub's view of the stack: every node with the top's stack id).
 */
export function stackHeadsResponse(ids: unknown, top: unknown, nodes: readonly StackNode[]) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const entry = byId.get(String(top))?.stackEntry;
  const members = nodes.filter(
    (node) => entry?.stack && node.stackEntry?.stack?.id === entry.stack.id,
  );
  return {
    nodes: (Array.isArray(ids) ? ids : []).map((id) => {
      const node = byId.get(String(id));
      return node ? { id: node.id, headRefOid: node.headRefOid } : null;
    }),
    top: entry
      ? {
          stackEntry: {
            position: entry.position,
            stack: {
              entries: {
                totalCount: members.length,
                nodes: members.map(({ id, state, stackEntry }) => ({
                  position: stackEntry?.position,
                  pullRequest: { id, state },
                })),
              },
            },
          },
        }
      : null,
  };
}

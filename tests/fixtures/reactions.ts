import type { ReactionContent } from '../../src/lib/model';

const ALL: ReactionContent[] = [
  'THUMBS_UP',
  'THUMBS_DOWN',
  'LAUGH',
  'HOORAY',
  'CONFUSED',
  'HEART',
  'ROCKET',
  'EYES',
];

/** What GitHub says of something one can react to, for unit tests and the E2E mock. */
export const reactionGroups = (used: Record<string, [count: number, mine?: boolean]> = {}) =>
  ALL.map((content) => ({
    content,
    viewerHasReacted: used[content]?.[1] ?? false,
    reactors: { totalCount: used[content]?.[0] ?? 0 },
  }));

export const reactableNode = (id: string, used?: Parameters<typeof reactionGroups>[0]) => ({
  id,
  viewerCanReact: true,
  reactionGroups: reactionGroups(used),
});

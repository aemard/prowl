import { formatNumber, type MessageKey, t } from '../../lib/i18n';
import type { Reactable, ReactionContent } from '../../lib/model';
import { wide } from '../state/fullPage';
import { currentReactions, toggleReaction } from '../state/reactions';
import { SmileyIcon } from './icons';
import { IconButton } from './ui/IconButton';
import { Menu } from './ui/Menu';
import './Reactions.css';

/** In GitHub's order. */
const EMOJI: Record<ReactionContent, [emoji: string, name: MessageKey]> = {
  THUMBS_UP: ['👍', 'reactionThumbsUp'],
  THUMBS_DOWN: ['👎', 'reactionThumbsDown'],
  LAUGH: ['😄', 'reactionLaugh'],
  HOORAY: ['🎉', 'reactionHooray'],
  CONFUSED: ['😕', 'reactionConfused'],
  HEART: ['❤️', 'reactionHeart'],
  ROCKET: ['🚀', 'reactionRocket'],
  EYES: ['👀', 'reactionEyes'],
};
const ALL = Object.keys(EMOJI) as ReactionContent[];

/**
 * The reactions to a message, each a button that adds or takes back one's own, and on the full
 * page the one that adds another. A card only shows those there are.
 */
export function Reactions({ to }: { to: Reactable | undefined }) {
  const reactions = to ? currentReactions(to) : [];
  const canAdd = wide.value && to?.canReact;
  if (!to || (reactions.length === 0 && !canAdd)) return null;
  return (
    <span class="reactions">
      {reactions.map(({ content, count, mine }) => (
        <button
          key={content}
          type="button"
          class="reactions__one"
          title={t(EMOJI[content][1])}
          aria-label={`${t(EMOJI[content][1])}, ${formatNumber(count)}`}
          aria-pressed={mine}
          disabled={!to.canReact}
          onClick={() => void toggleReaction(to, content)}
        >
          <span aria-hidden="true">{EMOJI[content][0]}</span> {formatNumber(count)}
        </button>
      ))}
      {canAdd && (
        <Menu
          items={ALL.map((content) => ({
            id: content,
            label: t(EMOJI[content][1]),
            icon: EMOJI[content][0],
            checked: reactions.some((reaction) => reaction.content === content && reaction.mine),
            checkRole: 'menuitemcheckbox',
            onSelect: () => void toggleReaction(to, content),
          }))}
          trigger={(props) => (
            <IconButton {...props} size="sm" label={t('addReaction')}>
              <SmileyIcon size={12} />
            </IconButton>
          )}
        />
      )}
    </span>
  );
}

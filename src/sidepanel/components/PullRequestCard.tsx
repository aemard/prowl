import { useEffect, useId, useRef } from 'preact/hooks';
import { formatNumber, t } from '../../lib/i18n';
import type { PullRequest, Turn } from '../../lib/model';
import { stackState } from '../../lib/stacks';
import type { ActivityKind } from '../state/prActivity';
import { collapse, expandedIds, toggleExpanded } from '../state/prDetail';
import { pollState } from '../state/store';
import { CardLabels } from './CardLabels';
import { GitHubLink } from './GitHubLink';
import { lazy } from './lazy';
import { CardChips, CardHead, CardNews, CardStats } from './PullRequestCardParts';
import { describePullRequest, pullRequestStatuses } from './prStatus';
import './PullRequestCard.css';
import './PullRequestCardCompact.css';
import './PullRequestCardMotion.css';

/** The expanded part (checks, reviewers, actions, dialogs) loads with the first expand. */
const PullRequestDetails = lazy(
  () => import('./PullRequestDetails').then((m) => m.PullRequestDetails),
  // Same id, so the expand button's aria-controls points at it while the chunk loads.
  ({ id }) => <div id={id} class="pr-detail" aria-busy="true" />,
);

export interface PullRequestCardProps {
  activity?: ActivityKind;
  pr: PullRequest;
  /** Changed since the user last saw it. */
  unseen: boolean;
  /** What changed since then, in words (`useNews`). */
  news?: string[];
  /** `Date.now()` from the list's ticker, so relative times stay current. */
  now: number;
  /** Notifications are off for this PR (local only). */
  muted?: boolean;
  /** In its section's "No activity" fold: the card says for how long instead of when it opened. */
  inactive?: boolean;
  /** ISO time the snooze ends, when the PR is snoozed. */
  snoozedUntil?: string | null;
  /** The card sits under its repository's header, so its own row shows only `#number`. */
  grouped?: boolean;
  /** The viewer's teams (`org/slug`) asked to review it, from `snapshot.teamRequests`. */
  teams?: readonly string[];
  /** Whose move it is (`whoseTurn`); the card shows a chip when it is the viewer's. */
  turn?: Turn;
}

function useCardInteractions(id: string) {
  const card = useRef<HTMLLIElement>(null);
  // Two conveniences on top of the chevron button, which is the keyboard and screen reader path:
  // a click on the card's summary (not on a link or button, nor a selection made to copy text)
  // toggles it, and Escape folds an expanded card back and keeps focus on its button instead of
  // losing it with the detail that had it. Native listeners: the card itself is not a control.
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const onClick = ({ target }: MouseEvent) => {
      const summary = (target as Element).closest('.pr-card__summary');
      if (summary && !(target as Element).closest('a, button') && !getSelection()?.toString()) {
        toggleExpanded(id);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || !expandedIds.value.includes(id))
        return;
      collapse(id);
      el.querySelector<HTMLElement>('.pr-card__toggle')?.focus();
    };
    el.addEventListener('click', onClick);
    el.addEventListener('keydown', onKeyDown);
    return () => {
      el.removeEventListener('click', onClick);
      el.removeEventListener('keydown', onKeyDown);
    };
  }, [id]);

  return card;
}

/**
 * One pull request in the list. The title is the link to GitHub; the chevron button (and a click
 * anywhere else on the card) expands it into its details, merge readiness first. The link and
 * the button are siblings, never nested, and each has its own name: the button says what it
 * opens and describes the card with every fact it shows, so a screen reader gets the whole card
 * in one stop. Chips pair color with an icon and a word; the unseen dot is also in the sentence.
 */
export function PullRequestCard({
  pr,
  activity,
  unseen,
  news = [],
  now,
  muted,
  inactive = false,
  snoozedUntil,
  grouped,
  teams,
  turn,
}: PullRequestCardProps) {
  const detailId = useId();
  const card = useCardInteractions(pr.id);
  const expanded = expandedIds.value.includes(pr.id);
  const statuses = pullRequestStatuses(pr, turn, now);
  const refreshingMerge = pollState.value?.mergePending?.includes(pr.id) === true;
  const teamRequest =
    teams && teams.length > 0 && t('reviewRequestedFrom', teams.map((t) => `@${t}`).join(', '));

  return (
    <li
      class="pr-card"
      ref={card}
      data-stack-position={pr.stack?.position}
      data-state={pr.stack ? stackState(pr) : undefined}
      data-activity={activity}
      inert={activity !== undefined && activity !== 'new'}
    >
      <div class="pr-card__body">
        <div class="pr-card__summary" data-pr-id={pr.id} data-unseen={unseen ? 'true' : undefined}>
          <CardHead
            unseen={unseen}
            pr={pr}
            activity={activity}
            now={now}
            muted={muted}
            snoozedUntil={snoozedUntil}
            inactive={inactive}
            grouped={grouped}
            expanded={expanded}
            detailId={detailId}
          />
          <GitHubLink
            class="pr-card__title"
            href={pr.url}
            title={pr.title}
            aria-label={`${pr.title}, ${pr.repo.nameWithOwner}#${pr.number}`}
          >
            {pr.title}
          </GitHubLink>
          <CardNews news={news} />
          <CardChips
            statuses={statuses}
            refreshingMerge={refreshingMerge}
            teams={teams}
            teamRequest={teamRequest}
          />
          <span class="pr-card__meta">
            <CardLabels labels={pr.labels} />
            <CardStats pr={pr} />
          </span>
          <span id={`${detailId}-facts`} hidden>
            {describePullRequest(pr, statuses, unseen, now, inactive)}
            {news.length > 0 && `. ${t('newSinceLastLook', news.join(t('listSeparator')))}`}
            {refreshingMerge && t('updatingMergeStatus2')}
            {teamRequest && `. ${teamRequest}`}
            {pr.stack &&
              `. ${t('stackPosition', formatNumber(pr.stack.position), formatNumber(pr.stack.size), formatNumber(pr.stack.number))}`}
          </span>
        </div>
        {expanded && <PullRequestDetails pr={pr} id={detailId} />}
      </div>
    </li>
  );
}

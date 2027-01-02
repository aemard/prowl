import type { ComponentProps } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef } from 'preact/hooks';
import { formatNumber, t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { stackState } from '../../lib/stacks';
import { openInList, wide } from '../state/fullPage';
import type { ActivityKind } from '../state/prActivity';
import { collapse, expandedIds, toggleExpanded } from '../state/prDetail';
import { pollState } from '../state/store';
import { CardLabels } from './CardLabels';
import { GitHubLink } from './GitHubLink';
import { lazy } from './lazy';
import { CardChips, CardHead, CardRow, CardStats } from './PullRequestCardParts';
import { describePullRequest, mainStatus, pullRequestStatuses } from './prStatus';
import './PullRequestCard.css';
import './PullRequestCardCompact.css';
import './PullRequestCardMotion.css';

/** The expanded part (checks, reviewers, actions, dialogs) loads with the first expand. */
const PullRequestDetails = lazy(
  () => import('./PullRequestDetails').then((m) => m.PullRequestDetails),
  // Same id, so the expand button's aria-controls points at it while the chunk loads.
  ({ id }) => <div id={id} class="pr-detail" aria-busy="true" />,
);

/** The full page's reading pane, which the side panel never loads. */
const FullPageDetails = lazy(
  () => import('./FullPageDetails').then((m) => m.FullPageDetails),
  ({ id }) => <div id={id} class="pr-detail pr-page" aria-busy="true" />,
);

export interface PullRequestCardProps {
  activity?: ActivityKind;
  pr: PullRequest;
  /** Changed since the user last saw it. */
  unseen: boolean;
  /** What changed since then, in words (`newsSince`). */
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
  /** Beside the list, which does not have it (`KeptCard`). */
  kept?: boolean;
  /** The viewer's teams (`org/slug`) asked to review it, from `snapshot.teamRequests`. */
  teams?: readonly string[];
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

/** Says that the list has the open card, for the full page to keep the one that leaves. */
function useOpenInList(id: string | false) {
  useLayoutEffect(() => {
    if (!id) return;
    openInList.value = id;
    return () => {
      if (openInList.peek() === id) openInList.value = undefined;
    };
  }, [id]);
}

/** Under the head: the title, which goes to GitHub, what is going on, labels and counts. */
function CardBody({ pr, ...chips }: { pr: PullRequest } & ComponentProps<typeof CardChips>) {
  return (
    <>
      <GitHubLink
        class="pr-card__title"
        href={pr.url}
        title={pr.title}
        aria-label={`${pr.title}, ${pr.repo.nameWithOwner}#${pr.number}`}
      >
        {pr.title}
      </GitHubLink>
      <CardChips {...chips} />
      <span class="pr-card__meta">
        <CardLabels labels={pr.labels} />
        <CardStats pr={pr} />
      </span>
    </>
  );
}

/** Everything the card shows, in words, for its button's description. */
function CardFacts({
  id,
  sentence,
  pr,
  news,
  refreshingMerge,
  teamRequest,
}: {
  id: string;
  sentence: string;
  pr: PullRequest;
  news: string[];
  refreshingMerge: boolean;
  teamRequest: string | false | undefined;
}) {
  return (
    <span id={`${id}-facts`} hidden>
      {sentence}
      {news.length > 0 && `. ${t('newSinceLastLook', news.join(t('listSeparator')))}`}
      {refreshingMerge && t('updatingMergeStatus2')}
      {teamRequest && `. ${teamRequest}`}
      {pr.stack &&
        `. ${t('stackPosition', formatNumber(pr.stack.position), formatNumber(pr.stack.size), formatNumber(pr.stack.number))}`}
    </span>
  );
}

/**
 * One pull request in the list. The title is the link to GitHub; the chevron button (and a click
 * anywhere else on the card) expands it into its details, merge readiness first. The link and
 * the button are siblings, never nested, and each has its own name: the button says what it
 * opens and describes the card with every fact it shows, so a screen reader gets the whole card
 * in one stop. On the full page it is a row that opens the pull request beside the
 * list. Chips pair color with an icon and a word; unseen changes are only in the sentence.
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
  kept = false,
  teams,
}: PullRequestCardProps) {
  const detailId = useId();
  const card = useCardInteractions(pr.id);
  const expanded = expandedIds.value.includes(pr.id);
  useOpenInList(expanded && !kept && pr.id);
  const statuses = pullRequestStatuses(pr);
  const refreshingMerge = pollState.value?.mergePending?.includes(pr.id) === true;
  const teamRequest =
    teams && teams.length > 0 && t('reviewRequestedFrom', teams.map((t) => `@${t}`).join(', '));

  const shown = { pr, expanded, detailId };
  const Details = wide.value ? FullPageDetails : PullRequestDetails;

  return (
    <li
      class="pr-card"
      ref={card}
      data-stack-position={pr.stack?.position}
      data-state={pr.stack ? stackState(pr) : undefined}
      data-activity={activity}
      // Not the one open on the full page: it stays (`KeptCard`), maybe with text being written.
      inert={activity !== undefined && activity !== 'new' && !(wide.value && expanded)}
    >
      <div class="pr-card__body">
        <div class="pr-card__summary" data-pr-id={pr.id} data-unseen={unseen ? 'true' : undefined}>
          {wide.value ? (
            <CardRow {...shown} status={mainStatus(statuses)} />
          ) : (
            <>
              <CardHead
                {...shown}
                activity={activity}
                now={now}
                muted={muted}
                snoozedUntil={snoozedUntil}
                inactive={inactive}
                grouped={grouped}
              />
              <CardBody
                pr={pr}
                statuses={statuses}
                refreshingMerge={refreshingMerge}
                teams={teams}
                teamRequest={teamRequest}
              />
            </>
          )}
          <CardFacts
            id={detailId}
            sentence={describePullRequest(pr, statuses, unseen, now, inactive)}
            pr={pr}
            news={news}
            refreshingMerge={refreshingMerge}
            teamRequest={teamRequest}
          />
        </div>
        {expanded && <Details pr={pr} id={detailId} />}
      </div>
    </li>
  );
}

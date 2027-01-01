import { countMessage, formatNumber, t, uiLocale } from '../../lib/i18n';
import { sameLogin } from '../../lib/login';
import { formatRelativeTime } from '../../lib/time/relative';
import { formatSnoozeEnd } from '../../lib/time/snooze';
import { toggleExpanded } from '../state/prDetail';
import { auth } from '../state/store';
import { GitHubLink } from './GitHubLink';
import {
  AlertIcon,
  BellSlashIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ClockIcon,
  CommentDiscussionIcon,
  CommentIcon,
  DotFillIcon,
  EyeIcon,
  FileDiffIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestDraftIcon,
  GitPullRequestIcon,
  PeopleIcon,
  PulseIcon,
  SyncIcon,
  XIcon,
} from './icons';
import type { IconComponent } from './icons/Icon';
import { PrMenu } from './PrMenu';
import type { PullRequestCardProps } from './PullRequestCard';
import { inactiveFor, type pullRequestStatuses, type StatusIcon } from './prStatus';
import { Avatar } from './ui/Avatar';
import { Badge } from './ui/Badge';
import { IconButton } from './ui/IconButton';

const STATUS_ICONS: Record<StatusIcon, IconComponent> = {
  closed: GitPullRequestClosedIcon,
  draft: GitPullRequestDraftIcon,
  check: CheckIcon,
  x: XIcon,
  dot: DotFillIcon,
  diff: FileDiffIcon,
  eye: EyeIcon,
  alert: AlertIcon,
  merge: GitMergeIcon,
};

type CardHeadProps = Pick<
  PullRequestCardProps,
  'pr' | 'now' | 'muted' | 'snoozedUntil' | 'grouped' | 'activity' | 'unseen' | 'news' | 'inactive'
> & { expanded: boolean; detailId: string };
type Statuses = ReturnType<typeof pullRequestStatuses>;

/** Who opened `pr`, in words, when it is not the viewer. */
function othersLogin(pr: PullRequestCardProps['pr']): string | null {
  const author = pr.author?.login;
  return author && !sameLogin(author, auth.value?.viewer.login ?? '') ? author : null;
}

function UnseenDot({ news }: { news: string[] }) {
  return (
    <span
      class="pr-card__dot"
      title={
        news.length > 0 ? t('newSinceLastLook', news.join(t('listSeparator'))) : t('unseenChanges')
      }
    />
  );
}

/**
 * The card on the full page, where the pull request itself is beside it: one line, with the mark of
 * its main status. The number goes to GitHub.
 */
export function CardRow({
  pr,
  unseen,
  news = [],
  status,
  expanded,
  detailId,
}: Pick<CardHeadProps, 'pr' | 'unseen' | 'news' | 'expanded' | 'detailId'> & {
  status: Statuses[number] | undefined;
}) {
  const Icon = status ? STATUS_ICONS[status.icon] : GitPullRequestIcon;
  return (
    <>
      {unseen && <UnseenDot news={news} />}
      <button
        type="button"
        class="pr-card__toggle pr-row"
        aria-label={t('detailsFor', pr.title)}
        aria-expanded={expanded}
        aria-controls={expanded ? detailId : undefined}
        aria-describedby={`${detailId}-facts`}
        onClick={() => toggleExpanded(pr.id)}
      >
        <span class="pr-row__status" data-tone={status?.tone} title={status?.detail}>
          <Icon size={12} />
        </span>
        <span class="pr-row__title" title={pr.title}>
          {pr.title}
        </span>
      </button>
      <GitHubLink
        class="pr-card__title pr-row__number"
        href={pr.url}
        title={`${pr.repo.nameWithOwner}#${pr.number}`}
        aria-label={`${pr.title}, ${pr.repo.nameWithOwner}#${pr.number}`}
      >
        #{pr.number}
      </GitHubLink>
    </>
  );
}

/** One row: unseen dot (its tooltip says what changed; the chips already show it), avatar, repo#number and age, last activity, flags, menu, chevron. */
export function CardHead({
  pr,
  activity,
  now,
  muted,
  snoozedUntil,
  inactive,
  grouped,
  unseen,
  news = [],
  expanded,
  detailId,
}: CardHeadProps) {
  return (
    <span class="pr-card__head">
      {unseen && <UnseenDot news={news} />}
      <Avatar src={pr.author?.avatarUrl} title={pr.author?.login} />
      <span class="pr-card__where">
        <span class="pr-card__repo" title={`${pr.repo.nameWithOwner}#${pr.number}`}>
          {!grouped && <span class="pr-card__repo-name">{pr.repo.nameWithOwner}</span>}
          <span class="pr-card__number">#{pr.number}</span>
        </span>
        <CardAge pr={pr} now={now} inactive={inactive} />
      </span>
      <CardUpdate pr={pr} now={now} activity={activity} inactive={inactive} />
      <CardFlags muted={muted} snoozedUntil={snoozedUntil} now={now} />
      <PrMenu pr={pr} now={now} />
      <IconButton
        class="pr-card__toggle"
        size="sm"
        label={t('detailsFor', pr.title)}
        aria-expanded={expanded}
        aria-controls={expanded ? detailId : undefined}
        aria-describedby={`${detailId}-facts`}
        onClick={() => toggleExpanded(pr.id)}
      >
        {expanded ? <ChevronUpIcon /> : <ChevronDownIcon />}
      </IconButton>
    </span>
  );
}

const ACTIVITY = {
  new: {
    Icon: GitPullRequestIcon,
    get label() {
      return t('justOpened');
    },
  },
  merged: {
    Icon: GitMergeIcon,
    get label() {
      return t('merged');
    },
  },
  closed: {
    Icon: GitPullRequestClosedIcon,
    get label() {
      return t('closed');
    },
  },
};

/** What is happening to the card, else its last activity (which an inactive card already says). */
function CardUpdate({
  pr,
  now,
  activity,
  inactive,
}: Pick<CardHeadProps, 'pr' | 'now' | 'activity' | 'inactive'>) {
  if (activity && activity !== 'fade') {
    const { Icon, label } = ACTIVITY[activity];
    return (
      <span class="pr-card__activity" role="status">
        <Icon size={12} />
        {label}
      </span>
    );
  }
  if (inactive) return null;
  return (
    <time
      class="pr-card__updated"
      dateTime={pr.updatedAt}
      title={t('lastActivity', new Date(pr.updatedAt).toLocaleString(uiLocale()))}
    >
      <PulseIcon size={12} />
      {formatRelativeTime(pr.updatedAt, now)}
    </time>
  );
}

function CardFlags({
  muted,
  snoozedUntil,
  now,
}: Pick<PullRequestCardProps, 'muted' | 'snoozedUntil' | 'now'>) {
  return (
    <>
      {muted && (
        <span class="pr-card__flag" title={t('notificationsMuted')}>
          <BellSlashIcon size={12} />
          <span class="sr-only">{t('notificationsMuted')}</span>
        </span>
      )}
      {snoozedUntil && (
        <span
          class="pr-card__flag"
          title={t('snoozedUntil', new Date(snoozedUntil).toLocaleString(uiLocale()))}
        >
          <ClockIcon size={12} />
          {t('snoozedUntil', formatSnoozeEnd(snoozedUntil, now))}
        </span>
      )}
    </>
  );
}

export function CardChips({
  statuses,
  refreshingMerge,
  teams,
  teamRequest,
}: {
  statuses: Statuses;
  refreshingMerge: boolean;
  teams?: readonly string[];
  teamRequest: string | false | undefined;
}) {
  if (!refreshingMerge && !teamRequest && statuses.length === 0) return null;
  return (
    <span class="pr-card__chips">
      {refreshingMerge && (
        <Badge
          variant="plain"
          icon={<SyncIcon size={12} />}
          title={t('checkingTheLatestMergeStatusOnGithub')}
        >
          {t('updatingMergeStatus')}
        </Badge>
      )}
      {teamRequest && (
        <Badge variant="plain" icon={<PeopleIcon size={12} />} title={teamRequest}>
          {teams?.map((t) => `@${t}`).join(', ')}
        </Badge>
      )}
      <StatusBadges statuses={statuses} />
    </span>
  );
}

/** States that ask for nothing. Problems, "Ready to merge" and how it ended keep their color. */
const isCalm = ({ id, tone }: Statuses[number]) =>
  tone === 'neutral' || tone === 'attention' || (tone === 'success' && id !== 'merge');

function StatusBadges({ statuses }: { statuses: Statuses }) {
  return (
    <>
      {statuses.map((status) => {
        const { id, tone, icon, label, detail } = status;
        const Icon = STATUS_ICONS[icon];
        return (
          <Badge
            key={id}
            class={isCalm(status) ? 'pr-card__calm' : undefined}
            variant="plain"
            tone={tone}
            icon={<Icon size={12} />}
            title={detail}
          >
            {label}
          </Badge>
        );
      })}
    </>
  );
}

/**
 * "Opened 9 d ago by alice" (the avatar alone is a 16 px picture with a tooltip; no name on
 * your own), or in the inactive fold "No activity for 40 days" (`inactiveFor`). Short of room,
 * "by alice" goes first, then the whole age: never cut mid-word (`.pr-card__age`).
 */
function CardAge({ pr, now, inactive }: Pick<PullRequestCardProps, 'pr' | 'now' | 'inactive'>) {
  const by = othersLogin(pr);
  const date = inactive ? pr.updatedAt : pr.createdAt;
  const full = new Date(date).toLocaleString(uiLocale());
  return (
    <span class="pr-card__age" title={by && !inactive ? t('openedBy', by) : undefined}>
      <time dateTime={date} title={inactive ? t('lastActivity', full) : t('opened', full)}>
        {inactive ? inactiveFor(pr, now) : t('opened', formatRelativeTime(pr.createdAt, now))}
      </time>
      {by && !inactive && <span class="pr-card__by">{t('by2', by)}</span>}
    </span>
  );
}

/** Comment and unresolved conversation counts, at the end of the labels' row. */
export function CardStats({ pr }: Pick<PullRequestCardProps, 'pr'>) {
  if (pr.commentCount === 0 && pr.unresolvedThreads === 0) return null;
  return (
    <span class="pr-card__foot">
      {pr.commentCount > 0 && (
        <span
          class="pr-card__stat"
          title={countMessage(pr.commentCount, 'commentCountOne', 'commentCountOther')}
        >
          <CommentIcon size={12} />
          {formatNumber(pr.commentCount)}
        </span>
      )}
      {pr.unresolvedThreads > 0 && (
        <span
          class="pr-card__stat"
          title={countMessage(pr.unresolvedThreads, 'unresolvedCountOne', 'unresolvedCountOther')}
        >
          <CommentDiscussionIcon size={12} />
          {t(
            'unresolved2',
            // More threads than the 100 read: the count is a lower bound.
            pr.incomplete?.includes('conversations')
              ? `${formatNumber(pr.unresolvedThreads)}+`
              : formatNumber(pr.unresolvedThreads),
          )}
        </span>
      )}
    </span>
  );
}

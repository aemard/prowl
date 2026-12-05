import { countMessage, formatNumber, t, uiLocale } from '../../lib/i18n';
import { sameLogin } from '../../lib/login';
import { formatRelativeTime } from '../../lib/time/relative';
import { formatSnoozeEnd } from '../../lib/time/snooze';
import { toggleExpanded } from '../state/prDetail';
import { auth } from '../state/store';
import {
  AlertIcon,
  BellIcon,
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
  draft: GitPullRequestDraftIcon,
  check: CheckIcon,
  x: XIcon,
  dot: DotFillIcon,
  diff: FileDiffIcon,
  eye: EyeIcon,
  alert: AlertIcon,
  merge: GitMergeIcon,
  bell: BellIcon,
};

type CardHeadProps = Pick<
  PullRequestCardProps,
  'pr' | 'now' | 'muted' | 'snoozedUntil' | 'grouped' | 'activity' | 'unseen' | 'inactive'
> & { expanded: boolean; detailId: string };
type Statuses = ReturnType<typeof pullRequestStatuses>;
/** Labels shown on a card; the rest collapse into "+N". */
const MAX_LABELS = 3;

/** Who opened `pr` when it is not the viewer: their own PRs fill their sections, no need to say. */
function othersLogin(pr: PullRequestCardProps['pr']): string | null {
  const author = pr.author?.login;
  return author && !sameLogin(author, auth.value?.viewer.login ?? '') ? author : null;
}

/**
 * One row: unseen dot, the author's avatar (not the viewer's own), repo#number and when it was
 * opened (or how long it has been idle in the inactive fold), last activity, flags, menu, chevron.
 */
export function CardHead({
  pr,
  activity,
  now,
  muted,
  snoozedUntil,
  inactive,
  grouped,
  unseen,
  expanded,
  detailId,
}: CardHeadProps) {
  const by = othersLogin(pr);
  return (
    <span class="pr-card__head">
      {unseen && <span class="pr-card__dot" title={t('unseenChanges')} />}
      {by && <Avatar src={pr.author?.avatarUrl} title={by} />}
      <span class="pr-card__where">
        <span class="pr-card__repo" title={`${pr.repo.nameWithOwner}#${pr.number}`}>
          {!grouped && <span class="pr-card__repo-name">{pr.repo.nameWithOwner}</span>}
          <span class="pr-card__number">#{pr.number}</span>
        </span>
        <CardAge pr={pr} now={now} inactive={inactive} by={by} />
      </span>
      <CardUpdate pr={pr} now={now} activity={activity} />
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

function CardUpdate({ pr, now, activity }: Pick<CardHeadProps, 'pr' | 'now' | 'activity'>) {
  if (activity && activity !== 'fade') {
    const { Icon, label } = ACTIVITY[activity];
    return (
      <span class="pr-card__activity" role="status">
        <Icon size={12} />
        {label}
      </span>
    );
  }
  return (
    <time
      class="pr-card__updated"
      dateTime={pr.updatedAt}
      title={t('lastActivity', new Date(pr.updatedAt).toLocaleString(uiLocale()))}
    >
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

function StatusBadges({ statuses }: { statuses: Statuses }) {
  return (
    <>
      {statuses.map(({ id, turn, tone, icon, label, detail }) => {
        const Icon = STATUS_ICONS[icon];
        return (
          <Badge
            key={id}
            tone={tone}
            variant={turn ? 'subtle' : 'plain'}
            icon={<Icon size={12} />}
            title={detail}
          >
            {/* A turn chip reads like an action ("Fix CI") but is a status: say whose move it is. */}
            {turn && <span class="sr-only">{t('yourTurnPrefix')} </span>}
            {label}
          </Badge>
        );
      })}
    </>
  );
}

/** The first labels on one line, the rest as "+N" (named in its tooltip). */
export function CardLabels({ pr }: Pick<PullRequestCardProps, 'pr'>) {
  const labels = pr.labels.slice(0, MAX_LABELS);
  const hidden = pr.labels.slice(MAX_LABELS);
  return (
    <>
      {pr.labels.length > 0 && (
        <span class="pr-card__labels">
          {labels.map(({ name, color }) => (
            <span class="pr-label" key={name} title={name} style={{ '--label-color': `#${color}` }}>
              {name}
            </span>
          ))}
          {hidden.length > 0 && (
            <span class="pr-label pr-label--more" title={hidden.map((l) => l.name).join(', ')}>
              +{formatNumber(hidden.length)}
            </span>
          )}
        </span>
      )}
    </>
  );
}

/**
 * "Opened 9 d ago by alice" (the avatar alone is a 16 px picture with a tooltip; no name on
 * your own), or in the inactive fold "No activity for 40 days" (`inactiveFor`).
 */
function CardAge({
  pr,
  now,
  inactive,
  by,
}: Pick<PullRequestCardProps, 'pr' | 'now' | 'inactive'> & { by: string | null }) {
  const date = inactive ? pr.updatedAt : pr.createdAt;
  const full = new Date(date).toLocaleString(uiLocale());
  return (
    <span class="pr-card__age" title={by && !inactive ? t('openedBy', by) : undefined}>
      <time dateTime={date} title={inactive ? t('lastActivity', full) : t('opened', full)}>
        {inactive ? inactiveFor(pr, now) : t('opened', formatRelativeTime(pr.createdAt, now))}
      </time>
      {by && !inactive && t('by2', by)}
    </span>
  );
}

/** Comment and unresolved conversation counts, at the end of the row. */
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

/**
 * What the toolbar icon shows: a count of the pull requests that need you (or that changed
 * since you last looked), whether one of them is red, and a tooltip saying why. Pure: the
 * service worker (`src/background/badge.ts`) paints the result.
 */
import { activityKey } from '../activity';
import { countMessage, type MessageKey, t } from '../i18n';
import {
  type BadgeMode,
  listedPullRequests,
  type PrLocalState,
  type PullRequest,
  type Snapshot,
} from '../model';
import { type Need, needsYou } from '../needsYou';
import { isSeen, isSnoozed } from '../storage/prLocal';

export interface BadgeView {
  /** Badge text: empty for none, `99+` above 99. */
  text: string;
  /** Tooltip of the toolbar icon. */
  title: string;
  /** A counted PR has failing CI (not only optional checks) or requested changes. */
  danger: boolean;
}

export const BADGE_TITLE = 'Prowl';
const MAX_SHOWN = 99;

/** How the tooltip counts each need, singular and plural, in this order, and which are red. */
const NEEDS: { need: Need; one: MessageKey; other: MessageKey; red?: true }[] = [
  {
    need: 'review_requested',
    one: 'badgeReviewRequestedOne',
    other: 'badgeReviewRequestedOther',
  },
  { need: 'ci_failed', one: 'badgeCiFailedOne', other: 'badgeCiFailedOther', red: true },
  {
    need: 'changes_requested',
    one: 'badgeChangesRequestedOne',
    other: 'badgeChangesRequestedOther',
    red: true,
  },
  { need: 'conflicts', one: 'badgeConflictsOne', other: 'badgeConflictsOther' },
  { need: 'ready_to_merge', one: 'badgeReadyToMergeOne', other: 'badgeReadyToMergeOther' },
];

/** A cleared badge: no text, the plain tooltip. */
export const NO_BADGE: BadgeView = { text: '', title: BADGE_TITLE, danger: false };

/**
 * The badge for `snapshot` under `mode`. Only PRs in a section count, never a snoozed one; a
 * muted one does: mute only silences notifications. `attention` counts the PRs that need the
 * viewer (`needsYou`); `unseen` counts PRs updated since the user saw them. No snapshot (signed
 * out) and `off` show nothing.
 */
export function computeBadge(
  snapshot: Snapshot | undefined,
  local: PrLocalState,
  mode: BadgeMode,
  now: number,
): BadgeView {
  if (!snapshot || mode === 'off') return NO_BADGE;
  const awake = listedPullRequests(snapshot).filter((pr) => !isSnoozed(local, pr.id, now));
  const needs = (pr: PullRequest) => needsYou(pr, snapshot.viewer.login);
  const counted = awake.filter((pr) =>
    mode === 'attention'
      ? needs(pr).length > 0
      : !isSeen(local, pr.id, pr.updatedAt, activityKey(pr)),
  );
  if (counted.length === 0) return NO_BADGE;

  const count = counted.length;
  const pulls = countMessage(count, 'pullCountOne', 'pullCountOther');
  const why = NEEDS.map(({ need, one, other }) => ({
    one,
    other,
    n: counted.filter((pr) => needs(pr).includes(need)).length,
  }))
    .filter(({ n }) => n > 0)
    .map(({ one, other, n }) => countMessage(n, one, other));
  return {
    text: count > MAX_SHOWN ? `${MAX_SHOWN}+` : String(count),
    title:
      mode === 'unseen'
        ? t('withUnseenChanges', BADGE_TITLE, pulls)
        : t('needingAttention', BADGE_TITLE, pulls, why.join(', ')),
    danger: NEEDS.some(({ need, red }) => red && counted.some((pr) => needs(pr).includes(need))),
  };
}

/** Pure helpers and copy for the settings screen. */
import { env } from '../../lib/env';
import { countMessage, t, uiLocale } from '../../lib/i18n';
import type { AuthState, BadgeMode, PrEventType, QuietHours, SectionKind } from '../../lib/model';
import type { SettingsPage } from '../state/router';

/** Where Prowl's code and docs live. Opened through `openGitHubUrl`, so on the GitHub origin. */
export const REPO_URL = `${env.webUrl}/aemard/prowl`;
/** The permission table of the privacy policy. */
export const PRIVACY_URL = `${REPO_URL}/blob/main/docs/privacy.md`;

export const PAGE_TITLES: Record<SettingsPage, string> = {
  sections: t('sections'),
  repositories: t('repositories'),
  notifications: t('notificationsAndBadge'),
  display: t('display'),
  refresh: t('refresh'),
  shortcuts: t('keyboardShortcuts'),
  ai: t('localAiLabel'),
  account: t('account2'),
  privacy: t('privacyAndPermissions'),
};

export const PRESET_DESCRIPTIONS: Record<Exclude<SectionKind, 'custom'>, string> = {
  your_turn: t('yourTurnPreset'),
  authored: t('pullRequestsYouOpened'),
  review_requested: t('pullRequestsThatAskYouForAReviewYour'),
  team_review_requested: t('reviewRequestsSentToYourTeams'),
  mentioned: t('pullRequestsThatMentionYou'),
  assigned: t('pullRequestsAssignedToYou'),
};

export const EVENT_LABELS: Record<PrEventType, { label: string; description?: string }> = {
  ci_failed: { label: t('ciFails') },
  ci_passed: { label: t('ciPasses'), description: t('afterItFailedBefore') },
  review_new: { label: t('newReview'), description: t('aReviewThatOnlyLeavesComments') },
  approved: { label: t('approved2') },
  changes_requested: { label: t('changesRequested2') },
  comment_new: { label: t('newComment') },
  ready_to_merge: { label: t('readyToMerge2') },
  merged: { label: t('merged') },
  closed: { label: t('closed') },
  review_requested: {
    label: t('reviewRequested'),
    description: t('reviewRequestedEventDescription'),
  },
  your_turn: { label: t('yourTurnSection'), description: t('yourTurnEventDescription') },
};

export const BADGE_HINTS: Record<BadgeMode, string> = {
  turn: t('yourTurnBadgeHint'),
  attention: t('countsPullRequestsThatNeedYouFailingCiChanges'),
  unseen: t('countsPullRequestsWithChangesYouHaveNotLooked'),
  off: t('theToolbarIconShowsNoNumber'),
};

/** What an unusual quiet window means: one that is empty or crosses midnight; null for the rest. */
export function quietHoursNote({ start, end }: Pick<QuietHours, 'start' | 'end'>): string | null {
  if (start === end) return t('startAndEndAreTheSameSoNothingIs');
  return end < start ? t('thisWindowCrossesMidnightAndEndsTheNextDay') : null;
}

export const TOKEN_TYPES: Record<AuthState['tokenType'], string> = {
  classic: t('classicPersonalAccessToken'),
  fine_grained: t('fineGrainedPersonalAccessToken'),
  oauth: t('oauthTokenSignedInWithGithub'),
  unknown: t('unknown'),
};

const DAY = 24 * 60 * 60_000;

/**
 * When the token expires, for the Account facts: "Never", "Nov 30, 2026 (in 31 days)" or
 * "Expired on …"; null when Prowl does not know (an older sign-in), so the row stays out.
 */
export function tokenExpiry(expiresAt: string | null | undefined, now: number): string | null {
  if (expiresAt === undefined) return null;
  if (expiresAt === null) return t('never');
  const date = new Date(expiresAt).toLocaleDateString(uiLocale(), { dateStyle: 'medium' });
  const left = Date.parse(expiresAt) - now;
  if (left <= 0) return t('expiredOn', date);
  const days = Math.floor(left / DAY);
  return t(
    'expiryDate',
    date,
    days === 0 ? t('inLessThanADay') : countMessage(days, 'inDaysOne', 'inDaysOther'),
  );
}

/** What each named permission lets Prowl do, in the order Settings lists them. */
const NAMED_PERMISSIONS: Record<string, { title: string; detail: string }> = {
  sidePanel: { title: t('sidePanel'), detail: t('showProwlInChromeSSidePanel') },
  storage: { title: t('storage'), detail: t('keepYourSettingsAndPullRequestsInThisBrowser') },
  alarms: {
    title: t('alarms'),
    detail: t('checkGithubOnAScheduleEvenWhenThePanel'),
  },
  notifications: { title: t('notifications'), detail: t('tellYouWhenAPullRequestChanges') },
};

interface PermissionRow {
  title: string;
  detail: string;
}

/** What the sites Prowl may contact let it do. Any other host gets Chrome's own wording. */
function describeOrigin(pattern: string): PermissionRow {
  const title = pattern.replace(/^[^:]+:\/\//, '').replace(/\/.*$/, '');
  if (pattern === `${env.apiUrl}/*`) {
    return { title, detail: t('readYourPullRequestsAndActOnThemUsing') };
  }
  if (pattern === `${env.webUrl}/*`) {
    return {
      title,
      detail: t('signInWithGithubProwlAsksForThisOnly'),
    };
  }
  return { title, detail: t('readAndChangeYourDataOnThisSite') };
}

/**
 * Plain-language rows for what Chrome says Prowl may do right now (`chrome.permissions.getAll()`):
 * the named permissions Prowl knows first, any other after them under its own name, then the sites.
 */
export function describePermissions({
  permissions = [],
  origins = [],
}: {
  permissions?: readonly string[];
  origins?: readonly string[];
}): PermissionRow[] {
  const known = Object.keys(NAMED_PERMISSIONS).filter((name) => permissions.includes(name));
  const unknown = permissions.filter((name) => !Object.hasOwn(NAMED_PERMISSIONS, name));
  return [
    ...known.map((name) => NAMED_PERMISSIONS[name] as PermissionRow),
    ...unknown.map((title) => ({ title, detail: t('notDescribedByThisVersionOfProwl') })),
    ...origins.map(describeOrigin),
  ];
}

import type { ComponentChildren } from 'preact';
import { formatNumber, t } from '../../lib/i18n';
import type { Settings } from '../../lib/model';
import { sectionLabel } from '../../lib/sectionLabel';
import { GitHubLink } from '../components/GitHubLink';
import {
  BellIcon,
  ChevronRightIcon,
  InboxIcon,
  KeyboardIcon,
  LinkExternalIcon,
  PaintbrushIcon,
  RepoIcon,
  ShieldLockIcon,
  SparkleIcon,
  SyncIcon,
} from '../components/icons';
import { Avatar } from '../components/ui/Avatar';
import { type SettingsPage, settingsHref } from '../state/router';
import { auth, settings, sync } from '../state/store';
import { SORTS, THEMES } from './SettingsDisplay';
import { PAGE_TITLES, PRIVACY_URL, REPO_URL, TOKEN_TYPES } from './SettingsModel';
import { BADGES } from './SettingsNotifications';

const onOff = (on: boolean) => (on ? t('settingOn') : t('off'));
const labelOf = <T extends string>(options: readonly { value: T; label: string }[], value: T) =>
  options.find((option) => option.value === value)?.label;

function repositoriesSummary({ repoInclude, repoExclude }: Settings): string {
  const included = repoInclude.length > 0 ? repoInclude.join(t('listSeparator')) : t('everyRepo');
  return repoExclude.length > 0
    ? `${included} · ${t('excludedCount', formatNumber(repoExclude.length))}`
    : included;
}

/** What each page is set to, so the home answers most questions without opening one. */
const SUMMARIES: Record<Exclude<SettingsPage, 'account'>, (current: Settings) => string> = {
  sections: ({ sections }) =>
    sections
      .filter((section) => section.enabled)
      .map(sectionLabel)
      .join(t('listSeparator')) || t('none'),
  repositories: repositoriesSummary,
  notifications: ({ notifications, badge }) =>
    t('notificationsSummary', onOff(notifications.enabled), labelOf(BADGES, badge) ?? ''),
  display: ({ theme, sort }) => `${labelOf(THEMES, theme)} · ${labelOf(SORTS, sort)}`,
  shortcuts: ({ singleKeyShortcuts }) => onOff(singleKeyShortcuts),
  refresh: ({ pollIntervalMinutes, maxPerSection }) =>
    t('refreshSummary', formatNumber(pollIntervalMinutes), formatNumber(maxPerSection)),
  ai: ({ localAi }) => onOff(localAi),
  privacy: () => (sync.value?.enabled ? t('settingsSyncOn') : t('settingsSyncOff')),
};

const ICONS = {
  sections: InboxIcon,
  repositories: RepoIcon,
  notifications: BellIcon,
  display: PaintbrushIcon,
  shortcuts: KeyboardIcon,
  refresh: SyncIcon,
  ai: SparkleIcon,
  privacy: ShieldLockIcon,
};

/** Rows by topic: what Prowl follows and tells, how it behaves, what it may do. */
const GROUPS = [
  ['sections', 'repositories', 'notifications'],
  ['display', 'shortcuts', 'refresh', 'ai'],
  ['privacy'],
] as const;

function Row({
  page,
  icon,
  label,
  summary,
}: {
  page: SettingsPage;
  icon: ComponentChildren;
  label: string;
  summary: string;
}) {
  return (
    <li>
      <a class="settings-nav__row" href={settingsHref(page)}>
        <span class="settings-nav__icon">{icon}</span>
        <span class="settings-nav__text">
          <span class="settings-nav__label">{label}</span>
          <span class="settings-nav__summary">{summary}</span>
        </span>
        <ChevronRightIcon />
      </a>
    </li>
  );
}

const ABOUT_LINKS = [
  // The README is the user's guide; docs/ is written for contributors.
  { label: t('documentation'), href: `${REPO_URL}#readme` },
  { label: t('privacy'), href: PRIVACY_URL },
  { label: t('sourceCode'), href: REPO_URL },
];

/** One screen: the account, then every topic with what it is set to now. */
export function SettingsHome() {
  const account = auth.value;
  return (
    <>
      <nav class="settings-nav" aria-label={t('settings')}>
        {account && (
          <ul>
            <Row
              page="account"
              icon={<Avatar src={account.viewer.avatarUrl} />}
              label={account.viewer.login}
              summary={TOKEN_TYPES[account.tokenType]}
            />
          </ul>
        )}
        {GROUPS.map((pages) => (
          <ul key={pages[0]}>
            {pages.map((page) => {
              const Icon = ICONS[page];
              return (
                <Row
                  key={page}
                  page={page}
                  icon={<Icon />}
                  label={PAGE_TITLES[page]}
                  summary={SUMMARIES[page](settings.value)}
                />
              );
            })}
          </ul>
        ))}
      </nav>
      <footer class="settings-about">
        <p class="settings-note">{t('versionNumber', chrome.runtime.getManifest().version)}</p>
        <ul class="settings-links">
          {ABOUT_LINKS.map(({ label, href }) => (
            <li key={label}>
              <GitHubLink class="settings-link" href={href}>
                {label}
                <LinkExternalIcon size={12} />
              </GitHubLink>
            </li>
          ))}
        </ul>
      </footer>
    </>
  );
}

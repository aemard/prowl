import type { ComponentChildren } from 'preact';
import { countMessage, formatNumber, t } from '../../lib/i18n';
import type { Settings } from '../../lib/model';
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
import { useOpenKey } from '../components/Shortcuts';
import { Avatar } from '../components/ui/Avatar';
import { Segmented } from '../components/ui/Segmented';
import { Switch } from '../components/ui/Switch';
import { type SettingsPage, settingsHref } from '../state/router';
import { saveSettings } from '../state/settings';
import { auth, settings, sync } from '../state/store';
import { DENSITIES, SORTS, THEMES } from './SettingsDisplay';
import { PAGE_TITLES, PRIVACY_URL, REPO_URL, TOKEN_TYPES } from './SettingsModel';
import './SettingsHome.css';

const onOff = (on: boolean) => (on ? t('settingOn') : t('off'));

function repositoriesSummary({ repoInclude, repoExclude }: Settings): string {
  const included = repoInclude.length > 0 ? repoInclude.join(t('listSeparator')) : t('everyRepo');
  return repoExclude.length > 0
    ? `${included} · ${t('excludedCount', formatNumber(repoExclude.length))}`
    : included;
}

/** The one thing each page is most often opened to check, short enough to sit beside its name. */
const SUMMARIES: Record<Exclude<SettingsPage, 'account'>, (current: Settings) => string> = {
  sections: ({ sections }) => {
    const shown = sections.filter((section) => section.enabled).length;
    return shown ? countMessage(shown, 'sectionsOnOne', 'sectionsOnOther') : t('none');
  },
  repositories: repositoriesSummary,
  notifications: ({ notifications: { enabled, events }, badge }) => {
    const on = Object.values(events).filter(Boolean).length;
    if (enabled && on) return countMessage(on, 'eventsOnOne', 'eventsOnOther');
    return badge === 'off' ? t('off') : t('badgeOnly');
  },
  display: ({ sort }) => SORTS.find(({ value }) => value === sort)?.label ?? '',
  shortcuts: ({ singleKeyShortcuts }) => onOff(singleKeyShortcuts),
  refresh: ({ pollIntervalMinutes }) => t('everyMinutes', formatNumber(pollIntervalMinutes)),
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

const PAGES = Object.keys(ICONS) as (keyof typeof ICONS)[];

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
        <span class="settings-nav__label">{label}</span>
        <span class="settings-nav__summary">{summary}</span>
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

const SHORT_THEMES = THEMES.map((theme) =>
  theme.value === 'system' ? { ...theme, label: t('themeSystem') } : theme,
);

/** The settings changed most, set right here; their pages hold them too, with the rest. */
function QuickSettings() {
  const { notifications, theme, density } = settings.value;
  return (
    <div class="settings-group settings-quick">
      <Switch
        label={t('notifications')}
        checked={notifications.enabled}
        onChange={(enabled) =>
          void saveSettings((current) => ({
            ...current,
            notifications: { ...current.notifications, enabled },
          }))
        }
      />
      <Segmented
        label={t('theme')}
        value={theme}
        options={SHORT_THEMES}
        onValueChange={(value) => void saveSettings({ theme: value })}
      />
      <Segmented
        label={t('densityLabel')}
        value={density}
        options={DENSITIES}
        onValueChange={(value) => void saveSettings({ density: value })}
      />
    </div>
  );
}

/** One screen: the settings changed most, every topic with what it is set to, the account. */
export function SettingsHome() {
  const account = auth.value;
  const openKey = useOpenKey();
  return (
    <>
      <QuickSettings />
      <h3 class="settings-nav__title">{t('allSettings')}</h3>
      <nav class="settings-nav" aria-label={t('settings')}>
        <ul>
          {PAGES.map((page) => {
            const Icon = ICONS[page];
            return (
              <Row
                key={page}
                page={page}
                icon={<Icon />}
                label={PAGE_TITLES[page]}
                summary={(page === 'shortcuts' && openKey) || SUMMARIES[page](settings.value)}
              />
            );
          })}
        </ul>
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

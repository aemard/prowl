import { t } from '../../lib/i18n';
import type { Density, Language, SortOrder, Theme } from '../../lib/model';
import {
  INACTIVE_FOLD_DAYS,
  MAX_PER_SECTION,
  MAX_POLL_INTERVAL_MINUTES,
  MIN_PER_SECTION,
  MIN_POLL_INTERVAL_MINUTES,
} from '../../lib/storage/settings';
import { formatDuration } from '../../lib/time/relative';
import { NumberField } from '../components/NumberField';
import { Select, type SelectOption } from '../components/ui/Select';
import { Switch } from '../components/ui/Switch';
import { saveSettings } from '../state/settings';
import { settings } from '../state/store';
import { SettingsGroup } from './SettingsGroup';
import { ShortcutsSettings } from './SettingsShortcuts';

export const THEMES: SelectOption<Theme>[] = [
  { value: 'system', label: t('matchSystem') },
  { value: 'light', label: t('light') },
  { value: 'dark', label: t('dark') },
];

export const SORTS: SelectOption<SortOrder>[] = [
  { value: 'updated', label: t('recentlyUpdated') },
  { value: 'created', label: t('newestFirst') },
  { value: 'repo', label: t('repository2') },
];

const DENSITIES: SelectOption<Density>[] = [
  { value: 'comfortable', label: t('densityComfortable') },
  { value: 'compact', label: t('densityCompact') },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const FOLD_CHOICES: SelectOption<string>[] = INACTIVE_FOLD_DAYS.map((days) => ({
  value: String(days),
  label: days === 0 ? t('off') : formatDuration(days * DAY_MS),
}));

const LANGUAGES: SelectOption<Language>[] = [
  { value: 'system', label: t('matchChromeLanguage') },
  { value: 'en', label: 'English' },
  { value: 'ja', label: '日本語' },
  { value: 'zh-CN', label: '简体中文' },
  { value: 'zh-TW', label: '繁體中文' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'es', label: 'Español' },
];

/** How Prowl looks: the panel itself, then the list, then the keyboard. */
export function DisplaySettings() {
  const { theme, language, sort, density, foldInactiveAfterDays, groupByRepo } = settings.value;
  return (
    <>
      <SettingsGroup>
        <Select
          label={t('theme')}
          value={theme}
          options={THEMES}
          onValueChange={(value) => void saveSettings({ theme: value })}
        />
        <Select
          label={t('language')}
          name="language"
          value={language}
          options={LANGUAGES}
          hint={t('languageHint')}
          onValueChange={(value) => void saveSettings({ language: value })}
        />
      </SettingsGroup>
      <SettingsGroup title={t('list')}>
        <Select
          label={t('densityLabel')}
          value={density}
          options={DENSITIES}
          hint={t('densityHint')}
          onValueChange={(value) => void saveSettings({ density: value })}
        />
        <Select
          label={t('sortPullRequestsBy')}
          value={sort}
          options={SORTS}
          onValueChange={(value) => void saveSettings({ sort: value })}
        />
        <Select
          label={t('foldInactiveLabel')}
          value={String(foldInactiveAfterDays)}
          options={FOLD_CHOICES}
          hint={t('foldInactiveHint')}
          onValueChange={(value) =>
            void saveSettings({
              foldInactiveAfterDays:
                INACTIVE_FOLD_DAYS.find((days) => String(days) === value) ?? foldInactiveAfterDays,
            })
          }
        />
        <Switch
          label={t('groupPullRequestsByRepository')}
          description={t('listsEachRepositorySPullRequestsUnderAHeader')}
          checked={groupByRepo}
          onChange={(checked) => void saveSettings({ groupByRepo: checked })}
        />
      </SettingsGroup>
      <ShortcutsSettings />
    </>
  );
}

/** How often Prowl asks GitHub, and what that costs of the hourly rate limit. */
export function RefreshSettings() {
  const { pollIntervalMinutes, maxPerSection } = settings.value;
  return (
    <SettingsGroup>
      <NumberField
        label={t('pullRequestsPerSection')}
        value={maxPerSection}
        min={MIN_PER_SECTION}
        max={MAX_PER_SECTION}
        hint={t('prowlOnlyWatchesThePullRequestsItLoads')}
        onCommit={(value) => void saveSettings({ maxPerSection: value }, { refresh: true })}
      />
      <NumberField
        label={t('refreshEveryMinutes')}
        value={pollIntervalMinutes}
        min={MIN_POLL_INTERVAL_MINUTES}
        max={MAX_POLL_INTERVAL_MINUTES}
        onCommit={(value) => void saveSettings({ pollIntervalMinutes: value })}
      />
      <p class="settings-note">{t('morePullRequestsAndShorterIntervalsUseMoreOfGitHub')}</p>
    </SettingsGroup>
  );
}

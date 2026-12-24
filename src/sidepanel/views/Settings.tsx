import type { ComponentType } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { ArrowLeftIcon } from '../components/icons';
import { IconLink } from '../components/ui/IconButton';
import { closeSettingsPage, type SettingsPage, settingsHref, settingsPage } from '../state/router';
import { AccountSettings } from './SettingsAccount';
import { DisplaySettings, RefreshSettings } from './SettingsDisplay';
import { SettingsGroup } from './SettingsGroup';
import { SettingsHome } from './SettingsHome';
import { LocalAiSettings } from './SettingsLocalAi';
import { PAGE_TITLES } from './SettingsModel';
import { NotificationsSettings } from './SettingsNotifications';
import { PrivacySettings } from './SettingsPrivacy';
import { RepositoriesSettings, SectionsSettings } from './SettingsScope';
import { ShortcutsSettings } from './SettingsShortcuts';

const PAGES: Record<SettingsPage, ComponentType> = {
  sections: SectionsSettings,
  repositories: RepositoriesSettings,
  notifications: NotificationsSettings,
  display: DisplaySettings,
  shortcuts: ShortcutsSettings,
  refresh: RefreshSettings,
  ai: () => (
    <SettingsGroup>
      <LocalAiSettings />
    </SettingsGroup>
  ),
  account: AccountSettings,
  privacy: PrivacySettings,
};

/** Escape leaves a page for the home, unless a field, menu or dialog has its own use for it. */
function useEscapeToHome(active: boolean) {
  // Listening before the title takes focus: an Escape right after opening counts.
  useLayoutEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if ((event.target as Element).closest('input, textarea, select, dialog, [role="menu"]'))
        return;
      closeSettingsPage();
    };
    addEventListener('keydown', onKeyDown);
    return () => removeEventListener('keydown', onKeyDown);
  }, [active]);
}

/**
 * Settings: a one-screen home whose rows say what is set now, and one short page per topic. Every
 * control saves as soon as it changes. Opening a page moves focus to its title; going back, to
 * the row it was opened from.
 */
export function SettingsView() {
  const page = settingsPage.value;
  const root = useRef<HTMLDivElement>(null);
  const previous = useRef(page);
  useLayoutEffect(() => {
    const from = previous.current;
    if (from === page) return;
    previous.current = page;
    scrollTo(0, 0);
    root.current
      ?.querySelector<HTMLElement>(page || !from ? 'h2' : `a[href="${settingsHref(from)}"]`)
      ?.focus({ preventScroll: true });
  }, [page]);
  useEscapeToHome(page !== undefined);
  if (!page) {
    return (
      <div class="settings" ref={root}>
        <h2 class="settings__title">{t('settings')}</h2>
        <SettingsHome />
      </div>
    );
  }
  const Page = PAGES[page];
  return (
    <div class="settings" ref={root}>
      <div class="settings__bar">
        <IconLink
          label={t('backToSettings')}
          href={settingsHref()}
          onClick={(event) => {
            event.preventDefault();
            closeSettingsPage();
          }}
        >
          <ArrowLeftIcon />
        </IconLink>
        <h2 class="settings__title" tabIndex={-1}>
          {PAGE_TITLES[page]}
        </h2>
      </div>
      <Page />
    </div>
  );
}

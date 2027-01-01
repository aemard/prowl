import { useState } from 'preact/hooks';
import { env } from '../../lib/env';
import { t, uiLocale } from '../../lib/i18n';
import { formatRelativeTime } from '../../lib/time/relative';
import { openGitHubUrl } from '../openUrl';
import { isFullPage, openFullPage } from '../state/fullPage';
import { searchOpen } from '../state/listContext';
import { route, routeHref } from '../state/router';
import { requestRefresh } from '../state/shortcuts';
import { auth, listRefreshing, settings, snapshot } from '../state/store';
import {
  AlertIcon,
  GearIcon,
  InfoIcon,
  LinkExternalIcon,
  ScreenFullIcon,
  SignOutIcon,
  SyncIcon,
  XIcon,
} from './icons';
import { ProwlMark } from './icons/ProwlMark';
import { SearchButton, SearchField } from './SearchField';
import { shortcutsOpen } from './Shortcuts';
import { SignOutDialog } from './SignOutDialog';
import { useStatusBanner } from './StatusBanner';
import { IconButton, IconLink } from './ui/IconButton';
import { Menu } from './ui/Menu';
import { useNow } from './useNow';
import './Header.css';

/**
 * The status banner's title as a small mark beside the list's age: the banner scrolls away with
 * the page, the header does not. The banner is what assistive tech announces.
 */
function ProblemMark() {
  const banner = useStatusBanner();
  if (!banner) return null;
  return (
    <span class="header__problem" data-tone={banner.tone} title={banner.title}>
      <AlertIcon size={12} />
    </span>
  );
}

function UpdatedAt() {
  useNow(15_000);
  const fetchedAt = snapshot.value?.fetchedAt;
  if (!fetchedAt) {
    return (
      <p class="header__updated">
        <ProblemMark />
        {listRefreshing.value ? t('updating') : t('notUpdatedYet')}
      </p>
    );
  }
  return (
    <p class="header__updated">
      <ProblemMark />
      <time dateTime={fetchedAt} title={new Date(fetchedAt).toLocaleString(uiLocale())}>
        {t('listUpdated2', formatRelativeTime(fetchedAt))}
      </time>
    </p>
  );
}

/**
 * Brand, "Updated 2 min ago", search, refresh, settings and account menu (all but the brand need
 * sign-in); the way back and the field on the search screen.
 */
export function Header() {
  const viewer = auth.value?.viewer;
  const inSettings = route.value === 'settings';
  const searching = !!viewer && !inSettings && searchOpen.value;
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);

  const profile = `${env.webUrl}/${encodeURIComponent(viewer?.login ?? '')}`;
  return (
    <header class="header">
      <ProwlMark size={20} />
      <div class="header__text">
        <h1 class="header__title">{t('prowl')}</h1>
        {viewer && <UpdatedAt />}
      </div>
      {searching && <SearchField />}
      {viewer && !inSettings && !searching && <SearchButton />}
      {viewer && !searching && (
        <div class="header__actions">
          <IconButton
            label={t('refresh')}
            // Only the list listens for it.
            shortcut={!inSettings && settings.value.singleKeyShortcuts ? 'r' : undefined}
            loading={listRefreshing.value}
            onClick={requestRefresh}
          >
            <SyncIcon />
          </IconButton>
          {!isFullPage && (
            <IconButton label={t('openFullPage')} onClick={() => void openFullPage()}>
              <ScreenFullIcon />
            </IconButton>
          )}
          <IconLink
            label={inSettings ? t('backToPullRequests') : t('settings')}
            href={routeHref(inSettings ? 'list' : 'settings')}
          >
            {inSettings ? <XIcon /> : <GearIcon />}
          </IconLink>
          <Menu
            align="end"
            items={[
              {
                id: 'profile',
                label: t('viewGithubProfile'),
                icon: <LinkExternalIcon />,
                href: profile,
                onSelect: () => void openGitHubUrl(profile),
              },
              {
                id: 'shortcuts',
                label: t('keyboardShortcuts'),
                shortcut: '?',
                icon: <InfoIcon />,
                onSelect: () => {
                  shortcutsOpen.value = true;
                },
              },
              'separator',
              {
                id: 'sign-out',
                label: t('signOut'),
                icon: <SignOutIcon />,
                danger: true,
                onSelect: () => setConfirmingSignOut(true),
              },
            ]}
            trigger={(props) => (
              <IconButton {...props} label={t('account', viewer.login)}>
                <img class="header__avatar" src={viewer.avatarUrl} alt="" width="20" height="20" />
              </IconButton>
            )}
          />
        </div>
      )}
      <SignOutDialog open={confirmingSignOut} onClose={() => setConfirmingSignOut(false)} />
    </header>
  );
}

import { useSignalEffect } from '@preact/signals';
import type { ComponentType } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { t } from '../lib/i18n';
import type { Theme } from '../lib/model';
import { Header } from './components/Header';
import { Loading } from './components/Loading';
import { lazy } from './components/lazy';
import { RefreshAnnouncer, ShortcutsDialog, useShortcuts } from './components/Shortcuts';
import { StatusBanner } from './components/StatusBanner';
import { ToastRegion } from './components/ui/Toast';
import { useRefreshOnOpen } from './state/freshness';
import { writing } from './state/reviewDrafts';
import { type Route, route } from './state/router';
import { hydrated, settings } from './state/store';
import { ListView } from './views/List';
import './App.css';
import './FullPage.css';

/** Settings is rarely opened: its own chunk, loaded on first visit. */
const SettingsView = lazy(() => import('./views/Settings').then((m) => m.SettingsView));
/** Sign-in (with the PAT and device-flow code) only runs signed out: its own chunk too. */
const OnboardingView = lazy(() => import('./views/Onboarding').then((m) => m.OnboardingView));

const VIEWS: Record<Route, ComponentType> = {
  list: ListView,
  settings: SettingsView,
  onboarding: OnboardingView,
};

// Loads when a message is first written, out of the startup chunk.
const ReviewDialog = lazy(() => import('./components/ReviewDialog').then((m) => m.ReviewDialog));

/** Accessible name of the main landmark, announced when focus moves there on navigation. */
const LABELS: Record<Route, string> = {
  get list() {
    return t('pullRequests');
  },
  get settings() {
    return t('settings');
  },
  get onboarding() {
    return t('signIn');
  },
};

/** `system` removes the override so tokens.css follows `prefers-color-scheme`. */
function applyTheme(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

function Shell() {
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const current = route.value;
  const View = VIEWS[current];

  // Move focus into the new view when the route changes (not on first load), so keyboard and
  // screen reader users land on what they just opened.
  useEffect(() => {
    if (firstRender.current) firstRender.current = false;
    else mainRef.current?.focus();
  }, [current]);

  useShortcuts(current === 'list');
  useRefreshOnOpen();

  return (
    <>
      <Header />
      <main ref={mainRef} class="app-main" tabIndex={-1} aria-label={LABELS[current]}>
        {current === 'settings' && <StatusBanner />}
        <View />
      </main>
      <ShortcutsDialog />
      {writing.value && <ReviewDialog />}
      <RefreshAnnouncer />
    </>
  );
}

/** The panel shell: skeleton until the store is hydrated, then header plus the current view. */
export function App() {
  useSignalEffect(() => {
    applyTheme(settings.value.theme);
    document.documentElement.dataset.density = settings.value.density;
  });
  return (
    <>
      {hydrated.value ? (
        <Shell />
      ) : (
        <>
          <Header />
          <Loading />
        </>
      )}
      <ToastRegion />
    </>
  );
}

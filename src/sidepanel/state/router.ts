/** Hash routes: signed-out users see sign-in; signed-in users can always reach their list. */
import { computed, signal } from '@preact/signals';
import { auth } from './store';

export type Route = 'list' | 'settings' | 'onboarding';

const HASHES: Record<Route, string> = {
  list: '#/',
  settings: '#/settings',
  onboarding: '#/onboarding',
};

/** The pages of the settings screen, `#/settings/<page>`; its home lists them. */
export const SETTINGS_PAGES = [
  'sections',
  'repositories',
  'notifications',
  'display',
  'shortcuts',
  'refresh',
  'ai',
  'account',
  'privacy',
] as const;
export type SettingsPage = (typeof SETTINGS_PAGES)[number];

/** The address of a view, for links to it. */
export const routeHref = (to: Route) => HASHES[to];

export const settingsHref = (page?: SettingsPage) =>
  page ? `${HASHES.settings}/${page}` : HASHES.settings;

/** Unknown and obsolete hashes fall back to the list. */
export function resolveRoute(hash: string, signedIn: boolean): Route {
  if (!signedIn) return 'onboarding';
  if (hash === HASHES.onboarding) return 'onboarding';
  return hash === HASHES.settings || hash.startsWith(`${HASHES.settings}/`) ? 'settings' : 'list';
}

const hash = signal(location.hash);
window.addEventListener('hashchange', () => {
  hash.value = location.hash;
});

export const route = computed(() => resolveRoute(hash.value, auth.value !== undefined));

/** The settings page shown; undefined on the settings home (and for a page that does not exist). */
export const settingsPage = computed(() =>
  SETTINGS_PAGES.find((page) => hash.value === settingsHref(page)),
);

/** Changes view from code; anything the user clicks to change view is a link (`routeHref`). */
export function navigate(to: Route, page?: SettingsPage): void {
  location.hash = to === 'settings' ? settingsHref(page) : HASHES[to];
  // hashchange is delivered later; switch views immediately.
  hash.value = location.hash;
}

/**
 * Back to the settings home: a step back when the page was opened from there, else in its place,
 * so Chrome's Back never reopens the page just left.
 */
export function closeSettingsPage(): void {
  const { navigation } = window;
  const before = navigation?.entries()[(navigation.currentEntry?.index ?? 0) - 1]?.url;
  if (before && new URL(before).hash === HASHES.settings) {
    history.back();
    return;
  }
  location.replace(HASHES.settings);
  hash.value = location.hash;
}

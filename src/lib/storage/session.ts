import { sameSignIn } from '../login';
import type { AuthState } from '../model';
import { getItem, removeItems, withLock } from './storage';

/** Short critical sections shared by panel and worker; never hold this during GitHub reads. */
export const SESSION_LOCK = 'prowl:session';

/**
 * Runs `task` under the session lock while `auth` is still the sign-in (`sameSignIn`, the one
 * rule the panel uses too), else resolves to undefined.
 */
export function withSignedIn<T>(auth: AuthState, task: () => Promise<T>): Promise<T | undefined> {
  return withLock(SESSION_LOCK, async () =>
    sameSignIn(await getItem('auth'), auth) ? task() : undefined,
  );
}

/** `chrome.storage.session` key of the events already reported (`notifier.ts`). */
export const NOTIFIED = 'notified';

/**
 * Forgets what a sign-in was told: the notifications on screen, the events already reported and
 * those waiting for the quiet-hours digest. On sign-out, and on a sign-in as another login.
 */
export async function forgetNotifications(): Promise<void> {
  const shown = await chrome.notifications.getAll();
  await Promise.all([
    chrome.storage.session.remove(NOTIFIED),
    removeItems('quietHeld'),
    ...Object.keys(shown).map((id) => chrome.notifications.clear(id)),
  ]);
}

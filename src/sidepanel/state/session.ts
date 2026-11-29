/** Signing in and out: what the panel owns of it (the worker reacts to the messages). */
import { env } from '../../lib/env';
import { t } from '../../lib/i18n';
import { sameLogin } from '../../lib/login';
import { type AuthState, STORAGE_KEYS } from '../../lib/model';
import { forgetSeenFacts } from '../../lib/storage/prLocal';
import { forgetNotifications, SESSION_LOCK } from '../../lib/storage/session';
import { getItem, removeItems, setItem, withLock } from '../../lib/storage/storage';
import { showToast } from '../components/ui/Toast';
import { sendToBackground } from './background';
import { navigate } from './router';

/**
 * Stores the validated sign-in (PAT or device flow), asks the worker for the first poll and shows
 * the list with its full header. A `warning` stays as a toast.
 */
export async function completeSignIn(
  auth: AuthState,
  warning: string | null = null,
): Promise<void> {
  await withLock(SESSION_LOCK, async () => {
    await forgetSeenFacts();
    // Never show one account's cached pull requests to another, nor its notifications.
    const cached = await getItem(STORAGE_KEYS.snapshot);
    if (cached && !sameLogin(cached.viewer.login, auth.viewer.login)) {
      await removeItems(STORAGE_KEYS.snapshot, STORAGE_KEYS.pollState);
      await forgetNotifications();
    }
    const context = await getItem('panelState');
    if (context && !sameLogin(context.login, auth.viewer.login)) await removeItems('panelState');
    // A new token may see other teams (read:org added): the first poll discovers them again.
    await removeItems(STORAGE_KEYS.teams);
    await setItem(STORAGE_KEYS.auth, auth);
  });
  void sendToBackground({ type: 'poll', reason: 'change' });
  navigate('list');
  if (warning) {
    showToast({ message: t('signedInAs', auth.viewer.login, warning), durationMs: 15_000 });
  }
}

/**
 * Forgets the account: the token and everything fetched with it. The route follows `auth` to
 * onboarding on its own; the worker clears its alarms, badge and notifications on `signedOut`.
 */
export async function signOut(): Promise<void> {
  await withLock(SESSION_LOCK, async () => {
    await forgetSeenFacts();
    await removeItems(
      STORAGE_KEYS.auth,
      STORAGE_KEYS.snapshot,
      STORAGE_KEYS.pollState,
      STORAGE_KEYS.teams,
      STORAGE_KEYS.panelState,
      STORAGE_KEYS.quietHeld,
    );
  });
  await sendToBackground({ type: 'signedOut' });
  await releaseGitHubWebAccess();
}

/**
 * Gives back the optional `github.com` host permission the device flow asked for. Chrome
 * refuses to remove a required one (e2e builds list the mock origin as required): ignored.
 */
export async function releaseGitHubWebAccess(): Promise<void> {
  try {
    await chrome.permissions.remove({ origins: [`${env.webUrl}/*`] });
  } catch {
    // Required in this build, or already gone.
  }
}

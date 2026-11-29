import { sameSignIn } from '../login';
import type { AuthState } from '../model';
import { getItem, withLock } from './storage';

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

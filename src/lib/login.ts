/** Who is signed in, compared as GitHub does. Pure: the worker, the panel and the diff share it. */
import type { AuthState } from './model';

/** GitHub logins ignore case: whether `login` names the account of `viewer`. */
export const sameLogin = (login: string | null | undefined, viewer: string): boolean =>
  login?.toLowerCase() === viewer.toLowerCase();

/**
 * Whether `a` and `b` are one sign-in: the same account, signed in at the same time. Rewriting
 * `auth` for that sign-in (a new object) keeps it; signing in again, or as another login, does not,
 * even with the same token, whose scopes may have changed since (`completeSignIn` drops the teams).
 * Worker writes (`withSignedIn`) and panel loaders share this rule.
 */
export const sameSignIn = (a: AuthState | undefined, b: AuthState | undefined): boolean =>
  a !== undefined &&
  b !== undefined &&
  a.createdAt === b.createdAt &&
  sameLogin(a.viewer.login, b.viewer.login);

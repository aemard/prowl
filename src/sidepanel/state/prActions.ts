/**
 * Running a change on GitHub from the panel (approve, request changes, comment; merge and
 * re-run later). One at a time per pull request: `pendingActions` is what disables the PR's other
 * buttons while one runs. The panel never writes `snapshot`: after GitHub confirmed, a forced poll
 * brings the new state in.
 */
import { signal } from '@preact/signals';
import { env } from '../../lib/env';
import { createGitHubClient, type GitHubClient } from '../../lib/github/client';
import { GitHubError } from '../../lib/github/errors';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { sameSignIn } from '../../lib/storage/session';
import { showToast } from '../components/ui/Toast';
import { sendToBackground } from './background';
import { auth } from './store';

/** PR id -> name of the action running on it (`Approve`, ...). */
export const pendingActions = signal<Readonly<Record<string, string>>>({});

/** `acme/web#12`: what toasts and labels call a pull request. */
export const prRef = ({ repo, number }: PullRequest) => `${repo.nameWithOwner}#${number}`;

/** "Merge acme/web#12": the accessible name of a button that runs `label` on `pr`. */
export const forPr = (label: string, pr: PullRequest) => t('forPr', label, prRef(pr));

/**
 * Runs `run` with a client for the signed-in account and reports the outcome in a toast: what
 * `run` resolved to, else `done`, on success (and a forced poll), `<name> failed: <GitHub's
 * message>` otherwise, or that message to `onError` when the caller shows it itself (a dialog's
 * field; it returns `false` when it can no longer show it, such as a dialog closed meanwhile, and
 * the toast says it). Resolves to whether it worked; it never rejects, does nothing while another
 * action of the PR runs, and drops the outcome (no toast, no poll, `false`) when another account
 * signed in meanwhile: `run` asks `current()` before acting on its own along the way.
 * `name` is the button's wording ("Approve", "Request changes") and names the pending action.
 */
export async function runPrAction(
  pr: PullRequest,
  name: string,
  /** The toast's verb, unless `run` resolves to one (a string: how the action ended). */
  done: string,
  run: (client: GitHubClient, current: () => boolean) => Promise<unknown>,
  onError?: (message: string) => unknown,
): Promise<boolean> {
  const session = auth.value;
  const token = session?.token;
  if (!token || pendingActions.value[pr.id]) return false;
  pendingActions.value = { ...pendingActions.value, [pr.id]: name };
  const current = () => sameSignIn(auth.value, session);
  try {
    const outcome = await run(createGitHubClient({ token, apiUrl: env.apiUrl }), current);
    if (!current()) return false;
    const verb = typeof outcome === 'string' && outcome ? outcome : done;
    showToast({ message: t('prDone', verb, prRef(pr)), tone: 'success' });
    void sendToBackground({ type: 'poll', reason: 'change' });
    return true;
  } catch (error) {
    if (!current()) return false;
    const reason = error instanceof GitHubError ? error.message : t('somethingWentWrong');
    if (!onError || onError(reason) === false)
      showToast({ message: t('failed3', name, reason), tone: 'danger' });
    return false;
  } finally {
    const { [pr.id]: _finished, ...others } = pendingActions.value;
    pendingActions.value = others;
  }
}

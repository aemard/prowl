import { t } from '../../lib/i18n';
import { sameLogin } from '../../lib/login';
import type { PullRequest } from '../../lib/model';
import { forPr, pendingActions, runPrAction } from '../state/prActions';
import { auth } from '../state/store';
import { GitPullRequestIcon, SyncIcon } from './icons';
import { Button } from './ui/Button';
import { Menu } from './ui/Menu';

/**
 * The GitHub calls load on first use: the card menu (`PrMenu`) is in the panel's startup bundle,
 * their mutations and the PR mapping they import need not be.
 */
const github = () => import('../../lib/github/maintenanceActions');

/**
 * Whether there is a failed check run to re-run (commit statuses and runs waiting for an action
 * cannot be) and the viewer may: GitHub requires write access to the repository.
 */
const canRerun = (pr: PullRequest) =>
  pr.state === 'open' && (pr.checks.rerunnable ?? pr.checks.failed) > 0 && pr.viewerCanMerge;

/** Whether the viewer may switch draft state: the author or anyone with write access. */
export const canToggleDraft = (pr: PullRequest, viewer: string) =>
  pr.state === 'open' && (pr.viewerCanMerge || sameLogin(pr.author?.login, viewer));

/** The base branch moved on: whoever may push to the PR can bring it in (GitHub's "behind"). */
const canUpdateBranch = (pr: PullRequest) =>
  pr.state === 'open' && pr.mergeStateStatus === 'behind' && pr.viewerCanUpdate;

const updateBranchWith = (pr: PullRequest, method: 'merge' | 'rebase') =>
  runPrAction(pr, t('updateBranch'), t('updatedTheBranchOf'), (client) =>
    github().then((m) => m.updateBranch(client, pr.id, pr.headSha, method)),
  );

export const draftActionName = (pr: PullRequest) =>
  pr.isDraft ? t('readyForReview') : t('convertToDraft');

export const rerun = (pr: PullRequest) =>
  runPrAction(pr, t('reRunFailedChecks'), t('reRunningFailedChecksOf'), (client) =>
    github().then((m) => m.rerunFailedChecks(client, pr.id, pr.headSha)),
  );

export const toggleDraft = (pr: PullRequest) =>
  runPrAction(
    pr,
    draftActionName(pr),
    pr.isDraft ? t('markedReadyForReview') : t('convertedToDraft'),
    (client) => github().then((m) => m.setDraft(client, pr.id, !pr.isDraft)),
  );

/** Re-run failed checks and the draft toggle, for the Actions row of an expanded card. */
export function MaintenanceActions({ pr }: { pr: PullRequest }) {
  const viewer = auth.value?.viewer.login;
  if (!viewer) return null;
  const pending = pendingActions.value[pr.id];
  const draftName = draftActionName(pr);
  return (
    <>
      {canRerun(pr) && (
        <Button
          size="sm"
          icon={<SyncIcon size={12} />}
          aria-label={forPr(t('reRunFailedChecks'), pr)}
          loading={pending === t('reRunFailedChecks')}
          disabled={pending !== undefined && pending !== t('reRunFailedChecks')}
          onClick={() => void rerun(pr)}
        >
          {t('rerunFailed')}
        </Button>
      )}
      {canUpdateBranch(pr) && (
        <Menu
          label={forPr(t('updateBranch'), pr)}
          items={[
            {
              id: 'merge',
              label: t('updateWithMerge'),
              onSelect: () => void updateBranchWith(pr, 'merge'),
            },
            {
              id: 'rebase',
              label: t('updateWithARebase'),
              onSelect: () => void updateBranchWith(pr, 'rebase'),
            },
          ]}
          trigger={(props) => (
            <Button
              {...props}
              size="sm"
              icon={<SyncIcon size={12} />}
              aria-label={forPr(t('updateBranch'), pr)}
              loading={pending === t('updateBranch')}
              disabled={pending !== undefined && pending !== t('updateBranch')}
            >
              {t('updateBranch')}
            </Button>
          )}
        />
      )}
      {pr.isDraft && canToggleDraft(pr, viewer) && (
        <Button
          size="sm"
          icon={<GitPullRequestIcon size={12} />}
          aria-label={forPr(draftName, pr)}
          loading={pending === draftName}
          disabled={pending !== undefined && pending !== draftName}
          onClick={() => void toggleDraft(pr)}
        >
          {draftName}
        </Button>
      )}
    </>
  );
}

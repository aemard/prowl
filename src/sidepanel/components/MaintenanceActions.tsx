import { t } from '../../lib/i18n';
import { sameLogin } from '../../lib/login';
import type { PullRequest } from '../../lib/model';
import { forPr, pendingActions, runPrAction } from '../state/prActions';
import { auth } from '../state/store';
import { ChevronDownIcon, GitPullRequestIcon, SyncIcon } from './icons';
import { Button } from './ui/Button';
import { Menu } from './ui/Menu';

/** The GitHub calls, and the PR mapping they import, load on first use. */
const github = () => import('../../lib/github/maintenanceActions');

/**
 * Whether there is a failed check run to re-run (commit statuses and runs waiting for an action
 * cannot be) and the viewer may: GitHub requires write access to the repository.
 */
const canRerun = (pr: PullRequest) =>
  pr.state === 'open' && (pr.checks.rerunnable ?? pr.checks.failed) > 0 && pr.viewerCanMerge;

/** Whether the viewer may mark the draft ready: its author or anyone with write access. */
const canMarkReady = (pr: PullRequest, viewer: string) =>
  pr.isDraft && pr.state === 'open' && (pr.viewerCanMerge || sameLogin(pr.author?.login, viewer));

/** The base branch moved on: whoever may push to the PR can bring it in (GitHub's "behind"). */
const canUpdateBranch = (pr: PullRequest) =>
  pr.state === 'open' && pr.mergeStateStatus === 'behind' && pr.viewerCanUpdate;

const updateBranchWith = (pr: PullRequest, method: 'merge' | 'rebase') =>
  runPrAction(pr, t('updateBranch'), t('updatedTheBranchOf'), (client) =>
    github().then((m) => m.updateBranch(client, pr.id, pr.headSha, method)),
  );

const rerun = (pr: PullRequest) =>
  runPrAction(pr, t('reRunFailedChecks'), t('reRunningFailedChecksOf'), (client) =>
    github().then((m) => m.rerunFailedChecks(client, pr.id, pr.headSha)),
  );

const markReady = (pr: PullRequest) =>
  runPrAction(pr, t('readyForReview'), t('markedReadyForReview'), (client) =>
    github().then((m) => m.markReady(client, pr.id)),
  );

/** Re-run failed checks, update the branch and "Ready for review", for an expanded card's actions. */
export function MaintenanceActions({ pr }: { pr: PullRequest }) {
  const viewer = auth.value?.viewer.login;
  if (!viewer) return null;
  const pending = pendingActions.value[pr.id];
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
              <ChevronDownIcon size={12} />
            </Button>
          )}
        />
      )}
      {canMarkReady(pr, viewer) && (
        <Button
          size="sm"
          icon={<GitPullRequestIcon size={12} />}
          aria-label={forPr(t('readyForReview'), pr)}
          loading={pending === t('readyForReview')}
          disabled={pending !== undefined && pending !== t('readyForReview')}
          onClick={() => void markReady(pr)}
        >
          {t('readyForReview')}
        </Button>
      )}
    </>
  );
}

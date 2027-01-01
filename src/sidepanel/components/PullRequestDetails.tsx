import { t } from '../../lib/i18n';
import { openFullPage } from '../state/handover';
import { forPr } from '../state/prActions';
import { settings } from '../state/store';
import { Deployments } from './Deployments';
import {
  DetailNotes,
  DetailSkeleton,
  Group,
  type PullRequestDetailsProps,
  useDetail,
} from './DetailParts';
import { GitHubButtonLink } from './GitHubLink';
import { ScreenFullIcon } from './icons';
import { LocalAi } from './LocalAi';
import { MaintenanceActions } from './MaintenanceActions';
import { MergeAction } from './MergeAction';
import { Checks, Reviewers } from './PullRequestDetailLists';
import { ReviewActions } from './ReviewActions';
import { ReviewThreads } from './ReviewThreads';
import { Button } from './ui/Button';

/**
 * What an expanded card shows: the actions on the PR (review, comment, merge) and what keeps it
 * from merging that the card does not say elsewhere, both at once from the list's own data; then,
 * once `ProwlPullRequestDetail` has loaded, its checks (failed first, with links), conversations
 * and reviewers.
 */
export function PullRequestDetails({ pr, id }: PullRequestDetailsProps) {
  const read = useDetail(pr);
  const { detail, waiting } = read;
  return (
    <div id={id} class="pr-detail">
      <fieldset class="pr-actions" aria-label={t('actionsFor2', String(pr.number))}>
        <MergeAction pr={pr} placement="merge" />
        <MaintenanceActions pr={pr} />
        <ReviewActions pr={pr} />
        <MergeAction pr={pr} placement="auto" />
        <Button
          size="sm"
          icon={<ScreenFullIcon size={12} />}
          aria-label={forPr(t('openFullPage'), pr)}
          onClick={() => void openFullPage(pr.id)}
        >
          {t('openFullPage')}
        </Button>
        <GitHubButtonLink href={`${pr.url}/files`}>{t('viewChangesOnGitHub')}</GitHubButtonLink>
      </fieldset>
      <DetailNotes pr={pr} detail={read} />
      {(detail || waiting) && (
        <>
          <Group id={`${id}-checks`} label={t('checks')}>
            {detail ? (
              <Checks
                pr={pr}
                checks={detail.checks}
                total={detail.checksTotal}
                labelledBy={`${id}-checks`}
              />
            ) : (
              <DetailSkeleton />
            )}
          </Group>
          {settings.value.localAi && <LocalAi pr={pr} />}
          {detail?.deployments && (
            <Deployments deployments={detail.deployments} id={`${id}-deployments`} />
          )}
          <ReviewThreads pr={pr} id={id} required={detail?.requiresConversationResolution} />
          <Group id={`${id}-reviewers`} label={t('reviewers')}>
            {detail ? (
              <Reviewers reviewers={detail.reviewers} labelledBy={`${id}-reviewers`} />
            ) : (
              <DetailSkeleton />
            )}
          </Group>
        </>
      )}
    </div>
  );
}

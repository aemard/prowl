import { approve } from '../../lib/github/reviewActions';
import { t } from '../../lib/i18n';
import { sameLogin } from '../../lib/login';
import type { PullRequest } from '../../lib/model';
import { forPr, pendingActions, prRef, runPrAction } from '../state/prActions';
import { type Written, writing } from '../state/reviewDrafts';
import { auth } from '../state/store';
import { CheckIcon, CommentIcon, FileDiffIcon } from './icons';
import { Button } from './ui/Button';

/**
 * Approve, request changes and comment, as buttons for the row of an expanded card's Actions.
 * Approving is one click (GitHub cannot take it back, so the toast does not offer to); the other
 * two open `ReviewDialog` for the message. Reviewing your own pull request is refused by GitHub,
 * so those two buttons are hidden for the author, and for a PR that is no longer open. While one
 * action runs, its other buttons are disabled. Session drafts survive folding cards and
 * switching views.
 */
export function ReviewActions({ pr }: { pr: PullRequest }) {
  const viewer = auth.value?.viewer.login;
  if (!viewer) return null;
  const pending = pendingActions.value[pr.id];
  const open = (kind: Written) => {
    writing.value = { pr, kind };
  };
  const canReview = pr.state === 'open' && !sameLogin(pr.author?.login, viewer);
  const state = (name: string) => ({
    loading: pending === name,
    disabled: pending !== undefined && pending !== name,
  });
  return (
    <>
      {canReview && (
        <Button
          size="sm"
          icon={<CheckIcon size={12} />}
          aria-label={forPr(t('approve'), pr)}
          {...state(t('approve'))}
          onClick={() =>
            void runPrAction(pr, t('approve'), t('approved2'), (client) =>
              approve(client, pr.id, undefined, pr.headSha),
            )
          }
        >
          {t('approve')}
        </Button>
      )}
      {canReview && (
        <Button
          size="sm"
          icon={<FileDiffIcon size={12} />}
          aria-label={forPr(t('requestChanges'), pr)}
          {...state(t('requestChanges'))}
          onClick={() => open('request_changes')}
        >
          {t('requestChanges')}
        </Button>
      )}
      <Button
        size="sm"
        icon={<CommentIcon size={12} />}
        aria-label={t('on', t('comment'), prRef(pr))}
        {...state(t('comment'))}
        onClick={() => open('comment')}
      >
        {t('comment')}
      </Button>
    </>
  );
}

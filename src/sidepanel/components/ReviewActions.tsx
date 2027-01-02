import { approve, sendComments } from '../../lib/github/reviewActions';
import { countMessage, t } from '../../lib/i18n';
import { sameLogin } from '../../lib/login';
import type { PullRequest } from '../../lib/model';
import { forPr, pendingActions, prRef } from '../state/prActions';
import { queuedReviews, sendReview } from '../state/queuedReview';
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
 * switching views. Comments waiting in a review (the full page) go out with either verdict, or
 * alone with a button of their own.
 */
export function ReviewActions({ pr }: { pr: PullRequest }) {
  const viewer = auth.value?.viewer.login;
  if (!viewer) return null;
  const pending = pendingActions.value[pr.id];
  const waiting = queuedReviews.value[pr.id]?.comments.length ?? 0;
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
            void sendReview(pr, t('approve'), t('approved2'), (client, sha, comments) =>
              approve(client, pr.id, undefined, sha, comments),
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
      {waiting > 0 && (
        <Button
          size="sm"
          variant="primary"
          {...state(t('sendComments'))}
          onClick={() =>
            void sendReview(pr, t('sendComments'), t('commentedOn'), (client, sha, comments = []) =>
              sendComments(client, pr.id, sha, comments),
            )
          }
        >
          {countMessage(waiting, 'sendCommentsOne', 'sendCommentsOther')}
        </Button>
      )}
    </>
  );
}

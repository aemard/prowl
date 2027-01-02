import { useRef, useState } from 'preact/hooks';
import { comment, MAX_BODY_LENGTH, requestChanges } from '../../lib/github/reviewActions';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { pendingActions, prRef, runPrAction } from '../state/prActions';
import { sendReview } from '../state/queuedReview';
import { reviewDrafts, setReviewDraft, type Written, writing } from '../state/reviewDrafts';
import { snapshot } from '../state/store';
import { isSend, sendKeys } from './ReplyBox';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { TextField } from './ui/TextField';

/** The two actions that need words: what the dialog says and what is sent with them. */
const WRITTEN = {
  request_changes: {
    get name() {
      return t('requestChanges');
    },
    description: (ref: string) => t('requestChangesDescription', ref),
    send: (pr: PullRequest, text: string, onError: (message: string) => void) =>
      sendReview(
        pr,
        t('requestChanges'),
        t('requestedChangesOn'),
        (client, sha, comments) => requestChanges(client, pr.id, text, sha, comments),
        onError,
      ),
  },
  comment: {
    get name() {
      return t('comment');
    },
    description: (ref: string) => t('addACommentToTheConversationOf', ref),
    send: (pr: PullRequest, text: string, onError: (message: string) => void) =>
      runPrAction(
        pr,
        t('comment'),
        t('commentedOn'),
        (client) => comment(client, pr.id, text),
        onError,
      ),
  },
} as const;

/**
 * The dialog that asks for a review's or comment's text (`writing`). It belongs to the panel, not
 * to the card that opened it: a poll that takes the card away (closed, merged, no longer asked
 * for) leaves the text being written alone. A failed send keeps the dialog and text open, with
 * the error next to the field.
 */
export function ReviewDialog() {
  const request = writing.value;
  return request ? <WrittenDialog key={`${request.pr.id} ${request.kind}`} {...request} /> : null;
}

function WrittenDialog({ pr: opened, kind }: { pr: PullRequest; kind: Written }) {
  const pr = snapshot.value?.pullRequests[opened.id] ?? opened;
  const [error, setError] = useState('');
  const field = useRef<HTMLElement>(null);
  const draft = reviewDrafts.value[pr.id]?.[kind] ?? '';
  const pending = pendingActions.value[pr.id];
  const { name, description, send: run } = WRITTEN[kind];

  // An error that arrives after the click is only read out when its field has focus.
  const fail = (message: string) => {
    setError(message);
    field.current?.focus();
  };
  // What is being sent cannot be taken back by closing the dialog.
  const close = () => {
    if (pending === undefined) writing.value = undefined;
  };
  const send = async () => {
    const text = draft.trim();
    if (!text) return fail(t('writeAMessageFirst'));
    if (await run(pr, text, fail)) {
      writing.value = undefined;
      setReviewDraft(pr.id, kind, '');
    }
  };

  return (
    <Dialog
      open
      onClose={close}
      title={name}
      description={description(prRef(pr))}
      footer={
        <>
          <Button disabled={pending !== undefined} onClick={close}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            loading={pending !== undefined}
            title={sendKeys()}
            onClick={() => void send()}
          >
            {name}
          </Button>
        </>
      }
    >
      <TextField
        label={t('message3')}
        multiline
        rows={4}
        required
        maxLength={MAX_BODY_LENGTH}
        value={draft}
        inputRef={field}
        error={error}
        readOnly={pending !== undefined}
        onKeyDown={(event) => {
          if (isSend(event) && pending === undefined) void send();
        }}
        onValueChange={(text) => {
          setError('');
          setReviewDraft(pr.id, kind, text);
        }}
      />
    </Dialog>
  );
}

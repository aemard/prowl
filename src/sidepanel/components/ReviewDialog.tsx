import { useRef, useState } from 'preact/hooks';
import type { GitHubClient } from '../../lib/github/client';
import { comment, MAX_BODY_LENGTH, requestChanges } from '../../lib/github/reviewActions';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { pendingActions, prRef, runPrAction } from '../state/prActions';
import { reviewDrafts, setReviewDraft, type Written, writing } from '../state/reviewDrafts';
import { snapshot } from '../state/store';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { TextField } from './ui/TextField';

/** The two actions that need words: what the dialog says and what is sent with them. */
const WRITTEN = {
  request_changes: {
    get name() {
      return t('requestChanges');
    },
    get done() {
      return t('requestedChangesOn');
    },
    description: (ref: string) => t('requestChangesDescription', ref),
    send: (client: GitHubClient, pr: PullRequest, text: string) =>
      requestChanges(client, pr.id, text, pr.headSha),
  },
  comment: {
    get name() {
      return t('comment');
    },
    get done() {
      return t('commentedOn');
    },
    description: (ref: string) => t('addACommentToTheConversationOf', ref),
    send: (client: GitHubClient, pr: PullRequest, text: string) => comment(client, pr.id, text),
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
  const { name, done, description, send: run } = WRITTEN[kind];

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
    if (await runPrAction(pr, name, done, (client) => run(client, pr, text), fail)) {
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
          <Button variant="primary" loading={pending !== undefined} onClick={() => void send()}>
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
        onValueChange={(text) => {
          setError('');
          setReviewDraft(pr.id, kind, text);
        }}
      />
    </Dialog>
  );
}

import { useState } from 'preact/hooks';
import {
  type ChangedFile,
  commentOnLine,
  type DiffPlace,
  type DiffRow,
} from '../../lib/github/files';
import type { QueuedComment } from '../../lib/github/reviewActions';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { changes } from '../state/changes';
import { pendingActions, runPrAction } from '../state/prActions';
import { dropQueued, queueComment, queuedReviews } from '../state/queuedReview';
import { reviewDrafts, setReviewDraft } from '../state/reviewDrafts';
import { loadThreads } from '../state/reviewThreads';
import { AlertIcon } from './icons';
import { ReplyBox } from './ReplyBox';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { recoverFocus } from './ui/focus';

const placeOf = (row: DiffRow) =>
  row.kind === 'del'
    ? ({ side: 'LEFT', line: row.before ?? 0 } as const)
    : ({ side: 'RIGHT', line: row.after ?? 0 } as const);

/** The text being written, by the line it was started from: it stays when more are taken in. */
const draftKind = (path: string, { side, line }: Pick<DiffPlace, 'side' | 'line'>) =>
  `line:${side}:${line}:${path}` as const;

/** `src/a.ts:41` or `src/a.ts:41-43`. */
const nameOf = ({ path, startLine, line }: DiffPlace) =>
  `${path}:${startLine === undefined ? '' : `${startLine}-`}${line}`;

/** Called before the box goes: returns what gives the focus back to its line. */
function keepPlace() {
  const line = document.activeElement?.closest('.diff__line');
  return () => recoverFocus(() => line?.querySelector<HTMLElement>('.diff__number') ?? null);
}

/** The lines from `first` to `last`, as GitHub takes them. */
function placeBetween(path: string, first: DiffRow, last: DiffRow): DiffPlace {
  const start = placeOf(first);
  const end = { path, ...placeOf(last) };
  return first === last ? end : { ...end, startLine: start.line, startSide: start.side };
}

/**
 * The box under a line: its comment is published at once and starts a conversation there, or
 * waits for the review it is sent with.
 */
export function LineComment({
  pr,
  file,
  rows: [first, last, anchor],
  onClose,
}: {
  pr: PullRequest;
  file: ChangedFile;
  /** The first and last lines it is about, and the one it was started from. */
  rows: [DiffRow, DiffRow, DiffRow];
  onClose: () => void;
}) {
  const [error, setError] = useState<string>();
  const place = placeBetween(file.path, first, last);
  const sha = changes.value[pr.id]?.sha ?? pr.headSha;
  const queue = queuedReviews.value[pr.id];
  const kind = draftKind(file.path, placeOf(anchor));
  const text = reviewDrafts.value[pr.id]?.[kind] ?? '';
  const name = t('on', t('comment'), nameOf(place));
  const busy = pendingActions.value[pr.id] !== undefined;
  const done = () => {
    setReviewDraft(pr.id, kind, '');
    onClose();
  };
  const send = async () => {
    setError(undefined);
    const recover = keepPlace();
    const sent = await runPrAction(
      pr,
      t('comment'),
      t('commentedOn'),
      (client) => commentOnLine(client, pr, sha, place, text),
      setError,
    );
    if (sent) {
      done();
      await loadThreads(pr);
    }
    recover();
  };
  const addToReview = () => {
    const recover = keepPlace();
    queueComment(pr.id, sha, { ...place, body: text.trim() });
    done();
    requestAnimationFrame(recover);
  };
  return (
    <div class="diff__aside">
      <ReplyBox
        label={name}
        send={t('comment')}
        sendLabel={name}
        text={text}
        busy={busy}
        onText={(next) => {
          setReviewDraft(pr.id, kind, next);
          setError(undefined);
        }}
        onClose={onClose}
        onSend={() => void send()}
      >
        {/* A review is about one commit: once the code moved, the one begun is sent first. */}
        {(!queue || queue.sha === sha) && (
          <Button size="sm" disabled={busy || text.trim() === ''} onClick={addToReview}>
            {t('addToReview')}
          </Button>
        )}
      </ReplyBox>
      {error && (
        <p class="review-thread__error" role="alert">
          <AlertIcon size={12} />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

/** A comment that waits for its review. Removed, its text is back in the box of its line. */
export function WaitingComment({ pr, comment }: { pr: PullRequest; comment: QueuedComment }) {
  const { body, ...place } = comment;
  return (
    <li class="review-thread">
      <p class="review-thread__where">
        <Badge size="sm">{t('waitingInYourReview')}</Badge>
        <code>{nameOf(place)}</code>
      </p>
      <p class="review-thread__text">{body}</p>
      <div class="review-thread__actions">
        <Button
          size="sm"
          aria-label={t('remove', nameOf(place))}
          disabled={pendingActions.value[pr.id] !== undefined}
          onClick={() => {
            dropQueued(pr.id, [comment]);
            setReviewDraft(pr.id, draftKind(comment.path, comment), body);
          }}
        >
          {t('remove2')}
        </Button>
      </div>
    </li>
  );
}

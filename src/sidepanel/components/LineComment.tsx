import { useEffect, useState } from 'preact/hooks';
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
import { copy } from './PrMenu';
import { ReplyBox } from './ReplyBox';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { recoverFocus } from './ui/focus';
import { showToast } from './ui/Toast';

const placeOf = (row: DiffRow) =>
  row.kind === 'del'
    ? ({ side: 'LEFT', line: row.before ?? 0 } as const)
    : ({ side: 'RIGHT', line: row.after ?? 0 } as const);

/** The text being written, by the line it was started from: it stays when more are taken in. */
const draftKind = (path: string, { side, line }: Pick<DiffPlace, 'side' | 'line'>) =>
  `line:${side}:${line}:${path}` as const;

/** Where the lines of a comment being written end, by its pull request and the line it started on. */
const ends = new Map<string, DiffPlace>();
export const keepEnd = (prId: string, path: string, from: DiffRow, to: DiffRow) =>
  ends.set(`${prId} ${draftKind(path, placeOf(from))}`, { path, ...placeOf(to) });

/** The lines of `file` a comment is being written on: a box that went (a push, a fold) comes back. */
export function draftedLines(prId: string, { path, rows }: ChangedFile) {
  const drafts = reviewDrafts.peek()[prId];
  if (!drafts || !Object.keys(drafts).some((kind) => kind.endsWith(`:${path}`))) return undefined;
  const isOn = (place: string) => (row: DiffRow) =>
    row.kind !== 'hunk' && draftKind(path, placeOf(row)) === place;
  const from = rows.find((row) => row.kind !== 'hunk' && drafts[draftKind(path, placeOf(row))]);
  if (!from) return undefined;
  const end = ends.get(`${prId} ${draftKind(path, placeOf(from))}`);
  return { from, to: (end && rows.find(isOn(draftKind(path, end)))) ?? from };
}

/** Where a comment goes. A line that leaves the changes hands back the one being written on it. */
function usePlace(prId: string, path: string, [first, last, anchor]: [DiffRow, DiffRow, DiffRow]) {
  const place = placeBetween(path, first, last);
  useEffect(
    () => () => {
      const kind = draftKind(place.path, placeOf(anchor));
      const text = reviewDrafts.peek()[prId]?.[kind]?.trim();
      const files = changes.peek()[prId]?.files;
      const isHere = (row: DiffRow) =>
        row.kind !== 'hunk' && draftKind(place.path, placeOf(row)) === kind;
      if (!text || !files || files.find(({ path }) => path === place.path)?.rows.some(isHere))
        return;
      setReviewDraft(prId, kind, '');
      showToast({
        message: t('commentNotSent', nameOf(place)),
        action: { label: t('copy'), onClick: () => void copy(text) },
        durationMs: 0,
      });
    },
    [],
  );
  return place;
}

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

/** The code a suggestion would replace; none from or to a removed line, which is gone. */
function codeBetween(rows: DiffRow[], first: DiffRow, last: DiffRow): string | undefined {
  if (first.kind === 'del' || last.kind === 'del') return undefined;
  return rows
    .slice(rows.indexOf(first), rows.indexOf(last) + 1)
    .filter(({ kind }) => kind !== 'del')
    .map(({ text }) => text)
    .join('\n');
}

/** GitHub's block for a change its author can take in one click, longer than any fence in it. */
function suggestionOf(code: string): string {
  const longest = Math.max(2, ...(code.match(/`{3,}/g) ?? []).map(({ length }) => length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}suggestion\n${code}\n${fence}`;
}

/** Adds to the comment the code it is about, for the person to edit. Once per comment. */
function SuggestButton({
  code,
  text,
  onText,
}: {
  code: string | undefined;
  text: string;
  onText: (text: string) => void;
}) {
  if (code === undefined || text.includes('```suggestion')) return null;
  return (
    <Button
      size="sm"
      onClick={(event) => {
        event.currentTarget.closest('.diff__aside')?.querySelector('textarea')?.focus();
        onText(`${text && `${text}\n\n`}${suggestionOf(code)}`);
      }}
    >
      {t('suggestChange')}
    </Button>
  );
}

function Refusal({ children }: { children: string }) {
  return (
    <p class="review-thread__error" role="alert">
      <AlertIcon size={12} />
      <span>{children}</span>
    </p>
  );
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
  const place = usePlace(pr.id, file.path, [first, last, anchor]);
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
        <SuggestButton
          code={codeBetween(file.rows, first, last)}
          text={text}
          onText={(next) => setReviewDraft(pr.id, kind, next)}
        />
        {/* A review is about one commit: once the code moved, the one begun is sent first. */}
        {(!queue || queue.sha === sha) && (
          <Button size="sm" disabled={busy || text.trim() === ''} onClick={addToReview}>
            {t('addToReview')}
          </Button>
        )}
      </ReplyBox>
      {error && <Refusal>{error}</Refusal>}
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
            const kind = draftKind(comment.path, comment);
            const written = reviewDrafts.value[pr.id]?.[kind];
            setReviewDraft(pr.id, kind, written ? `${written}\n\n${body}` : body);
          }}
        >
          {t('remove2')}
        </Button>
      </div>
    </li>
  );
}

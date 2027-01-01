import type { TargetedKeyboardEvent } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { type ChangedFile, commentOnLine, type DiffRow } from '../../lib/github/files';
import { formatNumber, t } from '../../lib/i18n';
import type { PullRequest, ReviewThread } from '../../lib/model';
import { changes, changesKey, loadChanges, threadsInDiff } from '../state/changes';
import { pendingActions, runPrAction } from '../state/prActions';
import { reviewDrafts, setReviewDraft } from '../state/reviewDrafts';
import { loadThreads, reviewThreads } from '../state/reviewThreads';
import { GitHubLink } from './GitHubLink';
import { AlertIcon, CommentDiscussionIcon } from './icons';
import { ReplyBox } from './ReplyBox';
import { Thread } from './ReviewThreads';
import { Button } from './ui/Button';
import { recoverFocus } from './ui/focus';
import { Skeleton } from './ui/Skeleton';
import './Changes.css';

/** Files open on arrival until this many rows are on the page; the others open on a click. */
const ROWS_OPEN = 600;
const SIGNS = { add: '+', del: '−', same: ' ' };

/** The box under a line: its comment starts a conversation there, published at once. */
function LineComment({
  pr,
  file,
  row,
  onClose,
}: {
  pr: PullRequest;
  file: ChangedFile;
  row: DiffRow;
  onClose: () => void;
}) {
  const [error, setError] = useState<string>();
  const side = row.kind === 'del' ? 'LEFT' : 'RIGHT';
  const line = (side === 'LEFT' ? row.before : row.after) ?? 0;
  const kind = `line:${side}:${line}:${file.path}` as const;
  const text = reviewDrafts.value[pr.id]?.[kind] ?? '';
  const name = t('on', t('comment'), `${file.path}:${line}`);
  const send = async () => {
    setError(undefined);
    const button = document.activeElement?.closest('.diff__line')?.querySelector('.diff__number');
    const at = {
      sha: changes.value[pr.id]?.sha ?? pr.headSha,
      path: file.path,
      side,
      line,
    } as const;
    const sent = await runPrAction(
      pr,
      t('comment'),
      t('commentedOn'),
      (client) => commentOnLine(client, pr, at, text),
      setError,
    );
    if (sent) {
      setReviewDraft(pr.id, kind, '');
      onClose();
      await loadThreads(pr);
    }
    recoverFocus(() => button as HTMLElement | null);
  };
  return (
    <div class="diff__aside">
      <ReplyBox
        label={name}
        send={t('comment')}
        sendLabel={name}
        text={text}
        busy={pendingActions.value[pr.id] !== undefined}
        onText={(next) => {
          setReviewDraft(pr.id, kind, next);
          setError(undefined);
        }}
        onClose={onClose}
        onSend={() => void send()}
      />
      {error && (
        <p class="review-thread__error" role="alert">
          <AlertIcon size={12} />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

/** Up and down move between the lines of a file, which is a single tab stop. */
function onLineKey(event: TargetedKeyboardEvent<HTMLButtonElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const from = event.currentTarget;
  if (!step) return;
  // Not the list's own arrows, which go from card to card.
  event.preventDefault();
  event.stopPropagation();
  const file = from.closest('.diff__rows');
  const lines = [...(file?.querySelectorAll<HTMLElement>('.diff__number') ?? [])];
  const next = lines[lines.indexOf(from) + step];
  if (!next) return;
  from.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
}

function Rows({
  pr,
  file,
  threads,
}: {
  pr: PullRequest;
  file: ChangedFile;
  threads: Map<DiffRow, ReviewThread[]>;
}) {
  const [writing, setWriting] = useState<number>();
  const first = file.rows.findIndex(({ kind }) => kind !== 'hunk');
  return (
    <div class="diff__rows">
      {file.rows.map((row, index) => {
        if (row.kind === 'hunk')
          return (
            <p class="diff__hunk" key={index}>
              {row.text || '⋯'}
            </p>
          );
        const line = row.after ?? row.before ?? 0;
        return (
          <div class="diff__line" data-kind={row.kind} key={index}>
            <button
              type="button"
              class="diff__number"
              tabIndex={index === first ? 0 : -1}
              aria-label={t('on', t('comment'), `${file.path}:${line}`)}
              // Which of two lines with one number (removed, added), and what it says.
              aria-description={`${SIGNS[row.kind]} ${row.text}`.trim()}
              title={t('comment')}
              onKeyDown={onLineKey}
              onClick={() => setWriting(index)}
            >
              {line}
            </button>
            <code class="diff__code">
              <span class="diff__sign">{SIGNS[row.kind]}</span>
              {row.text}
            </code>
            {threads.has(row) && (
              <ul class="diff__aside review-threads__list" aria-label={t('conversations')}>
                {threads.get(row)?.map((thread) => (
                  <Thread key={thread.id} pr={pr} thread={thread} inDiff />
                ))}
              </ul>
            )}
            {writing === index && (
              <LineComment pr={pr} file={file} row={row} onClose={() => setWriting(undefined)} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function FileChanges({
  pr,
  file,
  threads,
  openAtFirst,
}: {
  pr: PullRequest;
  file: ChangedFile;
  threads: Map<DiffRow, ReviewThread[]>;
  openAtFirst: boolean;
}) {
  const [open, setOpen] = useState(openAtFirst);
  const talks = file.rows.reduce((sum, row) => sum + (threads.get(row)?.length ?? 0), 0);
  return (
    <details class="diff" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary class="diff__file">
        <code class="diff__path">
          {file.previousPath && `${file.previousPath} → `}
          {file.path}
        </code>
        {talks > 0 && (
          <span class="diff__talks" title={t('conversations')}>
            <CommentDiscussionIcon size={12} /> {formatNumber(talks)}
          </span>
        )}
        <span class="diff__added">+{formatNumber(file.additions)}</span>
        <span class="diff__removed">−{formatNumber(file.deletions)}</span>
      </summary>
      {open &&
        (file.rows.length > 0 ? (
          <Rows pr={pr} file={file} threads={threads} />
        ) : (
          <p class="diff__hunk">{t('noTextDiff')}</p>
        ))}
    </details>
  );
}

/**
 * The full page's diff: each changed file with its open conversations on their lines, and a
 * comment on any line (its number is the button). Plain text: GitHub's own page has the colors.
 */
export function Changes({ pr, id }: { pr: PullRequest; id: string }) {
  const key = changesKey(pr);
  useEffect(() => {
    void loadChanges(pr);
  }, [key]);
  const unread = pr.unresolvedThreads > 0 && !reviewThreads.value[pr.id];
  useEffect(() => {
    if (unread) void loadThreads(pr);
  }, [unread]);
  const entry = changes.value[pr.id];
  const threads = threadsInDiff(pr.id);
  let rows = 0;
  return (
    <section class="changes" aria-labelledby={`${id}-changes`} aria-busy={entry?.loading}>
      <h3 class="pr-detail__label" id={`${id}-changes`}>
        {t('changes')}
      </h3>
      {entry?.error && (
        <p role="alert">
          <strong>{t('couldNotLoad')}</strong> {entry.error}{' '}
          <Button size="sm" onClick={() => void loadChanges(pr, true)}>
            {t('tryAgain')}
          </Button>
        </p>
      )}
      {!entry?.files && !entry?.error && <Skeleton shape="rect" height={120} />}
      {entry?.files?.map((file) => {
        rows += file.rows.length;
        return (
          <FileChanges
            key={`${entry.sha}:${file.path}`}
            pr={pr}
            file={file}
            threads={threads}
            openAtFirst={rows <= ROWS_OPEN}
          />
        );
      })}
      {entry?.complete === false && (
        <p>
          {t('someDetailsAreOnlyOnGitHub')}{' '}
          <GitHubLink href={`${pr.url}/files`}>{t('viewOnGitHub')}</GitHubLink>
        </p>
      )}
    </section>
  );
}

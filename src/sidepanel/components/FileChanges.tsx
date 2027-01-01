import type { TargetedKeyboardEvent, TargetedMouseEvent } from 'preact';
import { useState } from 'preact/hooks';
import type { ChangedFile, DiffRow } from '../../lib/github/files';
import type { QueuedComment } from '../../lib/github/reviewActions';
import { highlight } from '../../lib/highlight';
import { formatNumber, t } from '../../lib/i18n';
import type { PullRequest, ReviewThread } from '../../lib/model';
import { setViewed, viewedFiles } from '../state/changes';
import { CommentDiscussionIcon } from './icons';
import { LineComment, WaitingComment } from './LineComment';
import { Thread } from './ReviewThreads';

const SIGNS = { add: '+', del: '−', same: ' ' };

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

/** What is on the lines of the diff. */
export interface OnLines {
  threads: Map<DiffRow, ReviewThread[]>;
  waiting: Map<DiffRow, QueuedComment[]>;
}

interface FileProps {
  pr: PullRequest;
  file: ChangedFile;
  on: OnLines;
}

function Code({ path, text }: { path: string; text: string }) {
  return (
    <>
      {highlight(path, text).map(({ kind, text: part }) =>
        kind ? <span data-code={kind}>{part}</span> : part,
      )}
    </>
  );
}

function Rows({ pr, file, on }: FileProps) {
  /** The line the comment was started from, and the one it goes to, before or after it. */
  const [writing, setWriting] = useState<{ from: number; to: number }>();
  const first = file.rows.findIndex(({ kind }) => kind !== 'hunk');
  const top = writing ? Math.min(writing.from, writing.to) : -1;
  const bottom = writing ? Math.max(writing.from, writing.to) : -1;
  const write = (event: TargetedMouseEvent<HTMLElement>, index: number) => {
    const from = writing?.from ?? index;
    const between = file.rows.slice(Math.min(from, index), Math.max(from, index));
    // GitHub takes lines that follow each other only.
    const extend = event.shiftKey && !between.some(({ kind }) => kind === 'hunk');
    setWriting({ from: extend ? from : index, to: index });
  };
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
        const threads = on.threads.get(row);
        const waiting = on.waiting.get(row);
        return (
          <div
            class="diff__line"
            data-kind={row.kind}
            data-selected={index >= top && index <= bottom}
            key={index}
          >
            <button
              type="button"
              class="diff__number"
              tabIndex={index === first ? 0 : -1}
              aria-label={t('on', t('comment'), `${file.path}:${line}`)}
              // Which of two lines with one number (removed, added), and what it says.
              aria-description={`${SIGNS[row.kind]} ${row.text}`.trim()}
              title={t('commentHint')}
              onKeyDown={onLineKey}
              onClick={(event) => write(event, index)}
            >
              {line}
            </button>
            <code class="diff__code">
              <span class="diff__sign">{SIGNS[row.kind]}</span>
              <Code path={file.path} text={row.text} />
            </code>
            {(threads || waiting) && (
              <ul class="diff__aside review-threads__list" aria-label={t('conversations')}>
                {threads?.map((thread) => (
                  <Thread key={thread.id} pr={pr} thread={thread} inDiff />
                ))}
                {waiting?.map((comment) => (
                  <WaitingComment key={comment} pr={pr} comment={comment} />
                ))}
              </ul>
            )}
            {writing && index === bottom && (
              <LineComment
                pr={pr}
                file={file}
                rows={[file.rows[top] ?? row, row, file.rows[writing.from] ?? row]}
                onClose={() => setWriting(undefined)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** One file: its path and counts, folded or not, and whether the person has viewed it. */
export function FileChanges({
  id,
  pr,
  file,
  on,
  openAtFirst,
}: FileProps & { id: string; openAtFirst: boolean }) {
  const [chosen, setChosen] = useState<boolean>();
  const viewed = viewedFiles.value[pr.id];
  const isViewed = viewed?.has(file.path) ?? false;
  const open = chosen ?? (openAtFirst && !isViewed);
  const talks = file.rows.reduce(
    (sum, row) => sum + (on.threads.get(row)?.length ?? 0) + (on.waiting.get(row)?.length ?? 0),
    0,
  );
  return (
    <div class="diff" id={id}>
      <details
        open={open}
        onToggle={(event) => {
          if (event.currentTarget.open !== open) setChosen(event.currentTarget.open);
        }}
      >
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
            <Rows pr={pr} file={file} on={on} />
          ) : (
            <p class="diff__hunk">{t('noTextDiff')}</p>
          ))}
      </details>
      {viewed && (
        <label class="diff__viewed">
          <input
            type="checkbox"
            aria-label={t('on', t('viewed'), file.path)}
            checked={isViewed}
            onChange={() => {
              setChosen(isViewed);
              void setViewed(pr, file.path, !isViewed);
            }}
          />
          {t('viewed')}
        </label>
      )}
    </div>
  );
}

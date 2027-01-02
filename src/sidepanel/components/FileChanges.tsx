import type { TargetedKeyboardEvent, TargetedMouseEvent } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import {
  type Changed,
  changedWords,
  MORE,
  type ShownRow,
  shownRows,
  sideBySide,
} from '../../lib/diffRows';
import type { ChangedFile, DiffRow } from '../../lib/github/files';
import type { QueuedComment } from '../../lib/github/reviewActions';
import { highlight, type MarkedPart, markParts } from '../../lib/highlight';
import { formatNumber, t } from '../../lib/i18n';
import type { PullRequest, ReviewThread } from '../../lib/model';
import { readLines, setViewed, viewedFiles } from '../state/changes';
import { splitDiff } from '../state/listContext';
import { FileIcon } from './FileIcon';
import { FileMenu } from './FileMenu';
import { CommentDiscussionIcon } from './icons';
import { draftedLines, keepEnd, LineComment, WaitingComment } from './LineComment';
import { Thread } from './ReviewThreads';
import { recoverFocus } from './ui/focus';

const SIGNS = { add: '+', del: '−', same: ' ', hunk: '' };
const signOf = ({ kind }: DiffRow) => SIGNS[kind];

/** Up and down move between the lines of a file, which is a single tab stop. */
function onLineKey(event: TargetedKeyboardEvent<HTMLButtonElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  const from = event.currentTarget;
  if (!step) return;
  // Not the list's own arrows, which go from card to card.
  event.preventDefault();
  event.stopPropagation();
  const file = from.closest('.diff__rows');
  const lines = [...(file?.querySelectorAll<HTMLElement>('button.diff__number') ?? [])];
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

/** How many conversations a file has in the diff, with the comments that wait. */
export const talksOn = ({ rows }: ChangedFile, { threads, waiting }: OnLines) =>
  rows.reduce(
    (sum, row) => sum + (threads.get(row)?.length ?? 0) + (waiting.get(row)?.length ?? 0),
    0,
  );

interface FileProps {
  pr: PullRequest;
  file: ChangedFile;
  on: OnLines;
  /** One part of the changes: GitHub takes comments and marks on all of them only. */
  readOnly: boolean;
}

function Code({ path, row, changed }: { path: string; row: DiffRow; changed?: Changed }) {
  const parts: MarkedPart[] = highlight(path, row.text);
  return (
    <code class="diff__code">
      <span class="diff__sign">{signOf(row)}</span>
      {(changed ? markParts(parts, changed) : parts).map(({ kind, text: part, marked }) =>
        kind || marked ? (
          <span data-code={kind} data-changed={marked}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </code>
  );
}

/** The cut between two parts of the diff, which shows the lines above it. */
function Cut({
  text,
  place,
  onMore,
}: {
  text: string;
  place?: number;
  onMore?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <div class="diff__hunk" style={{ gridRow: place }}>
      <span class="diff__where">{text || '⋯'}</span>
      {onMore && (
        <button
          type="button"
          class="diff__more"
          disabled={busy}
          onClick={async (event) => {
            const file = event.currentTarget.closest('.diff');
            setBusy(true);
            await onMore();
            setBusy(false);
            recoverFocus(() => file?.querySelector<HTMLElement>('summary') ?? null);
          }}
        >
          {t('showMoreLines')}
        </button>
      )}
    </div>
  );
}

function LineNumber({
  path,
  row,
  first,
  onWrite,
}: {
  path: string;
  row: DiffRow;
  first: boolean;
  onWrite: (event: TargetedMouseEvent<HTMLElement>) => void;
}) {
  const line = row.after ?? row.before ?? 0;
  return (
    <button
      type="button"
      class="diff__number"
      tabIndex={first ? 0 : -1}
      aria-label={t('on', t('comment'), `${path}:${line}`)}
      // Which of two lines with one number (removed, added), and what it says.
      aria-description={`${signOf(row)} ${row.text}`.trim()}
      title={t('commentHint')}
      onKeyDown={onLineKey}
      onClick={onWrite}
    >
      {line}
    </button>
  );
}

/** The conversations on a line, and the comments that wait there. */
function Talks({ pr, row, on }: { pr: PullRequest; row: DiffRow; on: OnLines }) {
  const threads = on.threads.get(row);
  const waiting = on.waiting.get(row);
  if (!threads && !waiting) return null;
  return (
    <ul class="diff__aside review-threads__list" aria-label={t('conversations')}>
      {threads?.map((thread) => (
        <Thread key={thread.id} pr={pr} thread={thread} inDiff />
      ))}
      {waiting?.map((comment) => (
        <WaitingComment key={comment} pr={pr} comment={comment} />
      ))}
    </ul>
  );
}

/** The rows to show, and what shows more of those the diff leaves out. */
function useShownRows(pr: PullRequest, { path, rows }: ChangedFile) {
  const [lines, setLines] = useState<string[]>();
  const [counts, setCounts] = useState<Record<number, number>>({});
  const shown = useMemo(() => shownRows(rows, lines, counts), [rows, lines, counts]);
  const more = async (gap: number) => {
    const read = lines ?? (await readLines(pr, path));
    if (!read) return;
    setLines(read);
    setCounts((now) => ({ ...now, [gap]: (now[gap] ?? 0) + MORE }));
  };
  return { shown, more };
}

/** The lines the comment being written is about: a click starts on one, Shift takes in more. */
function useWriting(prId: string, file: ChangedFile, shown: ShownRow[], readOnly: boolean) {
  /** The line the comment was started from, and the one it goes to, before or after it. */
  const [writing, setWriting] = useState(() => (readOnly ? undefined : draftedLines(prId, file)));
  const ends = writing
    ? [writing.from, writing.to].map((end) => shown.findIndex(({ row }) => row === end))
    : [-1];
  const top = Math.min(...ends);
  const bottom = Math.max(...ends);
  const write = (event: TargetedMouseEvent<HTMLElement>, index: number, to: DiffRow) => {
    const start = ends[0] ?? -1;
    const between = shown.slice(Math.min(start, index), Math.max(start, index));
    // GitHub takes lines of one part of the diff only.
    const extend =
      event.shiftKey && writing && !between.some(({ row, extra }) => extra || row.kind === 'hunk');
    const from = extend ? writing.from : to;
    keepEnd(prId, file.path, from, to);
    setWriting({ from, to });
  };
  return { writing, top, bottom, write, close: () => setWriting(undefined) };
}

/** An unchanged line in the other version, beside it. The one that can be commented on is read out. */
function Before({ path, row }: { path: string; row: DiffRow }) {
  return (
    <div class="diff__before" aria-hidden="true">
      <span class="diff__number">{row.before}</span>
      <Code path={path} row={row} />
    </div>
  );
}

function Rows({ pr, file, on, readOnly }: FileProps) {
  const { shown, more } = useShownRows(pr, file);
  const { writing, top, bottom, write, close } = useWriting(pr.id, file, shown, readOnly);
  const words = useMemo(() => changedWords(file.rows), [file.rows]);
  const first = file.rows.find(({ kind }) => kind !== 'hunk');
  const split = splitDiff.value;
  const places = useMemo(() => (split ? sideBySide(shown) : []), [split, shown]);
  return (
    <div class="diff__rows" data-split={split}>
      {shown.map(({ row, extra, gap }, index) => {
        const key = `${row.kind}:${row.before}:${row.after}:${gap}`;
        if (row.kind === 'hunk')
          return (
            <Cut
              key={key}
              text={row.text}
              place={places[index]}
              onMore={gap === undefined || readOnly ? undefined : () => more(gap)}
            />
          );
        const selected = index >= top && index <= bottom;
        return (
          <div
            class="diff__line"
            data-kind={row.kind}
            data-selected={selected}
            data-after={row.after}
            style={{ gridRow: places[index] }}
            key={key}
          >
            {split && row.kind === 'same' && <Before path={file.path} row={row} />}
            {extra || readOnly ? (
              <span class="diff__number">{row.after ?? row.before}</span>
            ) : (
              <LineNumber
                path={file.path}
                row={row}
                first={row === first}
                onWrite={(event) => write(event, index, row)}
              />
            )}
            <Code path={file.path} row={row} changed={words.get(row)} />
            <Talks pr={pr} row={row} on={on} />
            {writing && index === bottom && (
              <LineComment
                pr={pr}
                file={file}
                rows={[shown[top]?.row ?? row, row, writing.from]}
                onClose={close}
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
  pr,
  file,
  on,
  readOnly,
  openAtFirst,
  wanted,
}: FileProps & { openAtFirst: boolean; wanted: boolean }) {
  const [chosen, setChosen] = useState<boolean | undefined>(() =>
    !readOnly && draftedLines(pr.id, file) ? true : undefined,
  );
  const viewed = readOnly ? undefined : viewedFiles.value[pr.id];
  const isViewed = viewed?.has(file.path) ?? false;
  const open = chosen ?? (wanted || (openAtFirst && !isViewed));
  const talks = talksOn(file, on);
  return (
    <div class="diff">
      <div class="diff__tools">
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
        <FileMenu pr={pr} file={file} />
      </div>
      <details
        open={open}
        onToggle={(event) => {
          if (event.currentTarget.open !== open) setChosen(event.currentTarget.open);
        }}
      >
        <summary class="diff__file">
          <FileIcon path={file.path} />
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
            <Rows pr={pr} file={file} on={on} readOnly={readOnly} />
          ) : (
            <p class="diff__hunk">{t('noTextDiff')}</p>
          ))}
      </details>
    </div>
  );
}

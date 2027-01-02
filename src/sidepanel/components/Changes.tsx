import { useEffect, useState } from 'preact/hooks';
import { isGenerated } from '../../lib/diffRows';
import type { PartPath } from '../../lib/github/commits';
import type { DiffRow } from '../../lib/github/files';
import type { QueuedComment } from '../../lib/github/reviewActions';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import {
  asShown,
  changes,
  changesKey,
  isAt,
  loadChanges,
  shownFiles,
  spacesHidden,
  threadsInDiff,
} from '../state/changes';
import { loadCommits, loadPart, parts, partsOf } from '../state/parts';
import { queuedReviews } from '../state/queuedReview';
import { loadThreads, reviewThreads, threadsStale } from '../state/reviewThreads';
import { FileChanges } from './FileChanges';
import { FileIndex, type LinePlace, useFileKeys } from './FileIndex';
import { GitHubLink } from './GitHubLink';
import { WaitingComment } from './LineComment';
import { Button } from './ui/Button';
import { Skeleton } from './ui/Skeleton';
import './Changes.css';

/** Files open on arrival until this many rows are on the page; the others open on a click. */
const ROWS_OPEN = 1500;

/** The comments that wait, by the row they are on, and those of a commit no longer shown. */
function waitingInDiff(prId: string) {
  const files = shownFiles(prId);
  const sha = changes.value[prId]?.sha;
  const queue = queuedReviews.value[prId];
  const placed = new Map<DiffRow, QueuedComment[]>();
  const lost: QueuedComment[] = [];
  for (const comment of queue?.comments ?? []) {
    const rows = queue?.sha === sha ? files?.find(({ path }) => path === comment.path)?.rows : [];
    const row = rows?.find(isAt(comment));
    if (row) placed.set(row, [...(placed.get(row) ?? []), comment]);
    else lost.push(comment);
  }
  return { placed, lost };
}

/** All the changes, or the part of them chosen. A part that a new push took away goes back to all. */
function useShown(pr: PullRequest) {
  const key = changesKey(pr);
  const [chosen, setPart] = useState<PartPath | ''>('');
  const part = partsOf(pr.id).some(({ value }) => value === chosen) ? chosen : '';
  const load = (again: boolean) => {
    if (part) void loadPart(pr, part, again);
    else void loadChanges(pr, again);
  };
  useEffect(() => load(false), [key, part]);
  useEffect(() => {
    void loadCommits(pr);
  }, [key]);
  const entry = part ? parts.value[part] : changes.value[pr.id];
  return { part, setPart, entry, files: asShown(entry?.files), retry: () => load(true) };
}

/** The comments that wait for the review but have no line here any more. */
function LostComments({ pr, lost }: { pr: PullRequest; lost: QueuedComment[] }) {
  if (lost.length === 0) return null;
  return (
    <ul class="review-threads__list" aria-label={t('waitingInYourReview')}>
      {lost.map((comment) => (
        <WaitingComment key={comment} pr={pr} comment={comment} />
      ))}
    </ul>
  );
}

/**
 * The full page's diff: each changed file with its open conversations on their lines, and a
 * comment on any line (its number is the button), sent at once or with the review. One commit, or
 * what came since one's own review, can be read alone. `goTo` is the line to open it on.
 */
export function Changes({ pr, goTo }: { pr: PullRequest; goTo?: LinePlace }) {
  const { part, setPart, entry, files, retry } = useShown(pr);
  const talks = reviewThreads.value[pr.id];
  const unread = (pr.unresolvedThreads > 0 && !talks) || threadsStale(talks, pr);
  useEffect(() => {
    if (unread) void loadThreads(pr);
  }, [unread]);
  const { placed: waiting, lost } = waitingInDiff(pr.id);
  const on = { threads: threadsInDiff(pr.id), waiting };
  const { box, current, show } = useFileKeys(files, goTo);
  let rows = 0;
  return (
    <div class="changes" aria-busy={entry?.loading} ref={box}>
      {(files || part) && (
        <FileIndex
          pr={pr}
          files={files ?? []}
          on={on}
          current={current}
          onShow={show}
          part={part}
          onPart={setPart}
        />
      )}
      <div class="changes__files">
        {entry?.error && <LoadError error={entry.error} onRetry={retry} />}
        {!files && !entry?.error && <Skeleton shape="rect" height={120} />}
        {files && <LostComments pr={pr} lost={lost} />}
        {files?.map((file) => {
          const generated = isGenerated(file.path);
          if (!generated) rows += file.rows.length;
          return (
            <FileChanges
              key={`${part || changes.value[pr.id]?.sha}:${spacesHidden.value}:${file.path}`}
              pr={pr}
              file={file}
              on={on}
              readOnly={part !== ''}
              wanted={file.path === goTo?.path}
              openAtFirst={!generated && rows <= ROWS_OPEN}
            />
          );
        })}
        {entry?.complete === false && (
          <p>
            {t('someDetailsAreOnlyOnGitHub')}{' '}
            <GitHubLink href={`${pr.url}/files`}>{t('viewOnGitHub')}</GitHubLink>
          </p>
        )}
      </div>
    </div>
  );
}

function LoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <p role="alert">
      <strong>{t('couldNotLoad')}</strong> {error}{' '}
      <Button size="sm" onClick={onRetry}>
        {t('tryAgain')}
      </Button>
    </p>
  );
}

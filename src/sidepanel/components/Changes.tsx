import { useEffect } from 'preact/hooks';
import type { ChangedFile, DiffRow } from '../../lib/github/files';
import type { QueuedComment } from '../../lib/github/reviewActions';
import { formatNumber, t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import {
  changes,
  changesKey,
  isAt,
  loadChanges,
  threadsInDiff,
  viewedFiles,
} from '../state/changes';
import { queuedReviews } from '../state/queuedReview';
import { loadThreads, reviewThreads, threadsStale } from '../state/reviewThreads';
import { FileChanges } from './FileChanges';
import { GitHubLink } from './GitHubLink';
import { CheckIcon } from './icons';
import { WaitingComment } from './LineComment';
import { Button } from './ui/Button';
import { Skeleton } from './ui/Skeleton';
import './Changes.css';

/** Files open on arrival until this many rows are on the page; the others open on a click. */
const ROWS_OPEN = 1500;

/** Every file, to go to one: its name first, then its folder. */
function FileIndex({ pr, files, id }: { pr: PullRequest; files: ChangedFile[]; id: string }) {
  const viewed = viewedFiles.value[pr.id];
  const show = (index: number) => {
    const file = document.getElementById(`${id}-file-${index}`);
    const details = file?.querySelector('details');
    if (details) details.open = true;
    file?.scrollIntoView();
    file?.querySelector('summary')?.focus({ preventScroll: true });
  };
  return (
    <nav class="changes__index" aria-label={t('files')}>
      {viewed && (
        <p class="pr-detail__label">
          {t('filesViewed', formatNumber(viewed.size), formatNumber(files.length))}
        </p>
      )}
      <ul>
        {files.map(({ path }, index) => {
          const cut = path.lastIndexOf('/') + 1;
          return (
            <li key={path}>
              <button type="button" class="changes__file" title={path} onClick={() => show(index)}>
                <span class="changes__name">{path.slice(cut)}</span>
                {viewed?.has(path) && (
                  <span class="changes__viewed" title={t('viewed')}>
                    <CheckIcon size={12} />
                    <span class="sr-only">{t('viewed')}</span>
                  </span>
                )}
                <span class="changes__folder">{path.slice(0, cut)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The comments that wait, by the row they are on, and those of a commit no longer shown. */
function waitingInDiff(prId: string) {
  const { files, sha } = changes.value[prId] ?? {};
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

/**
 * The full page's diff: each changed file with its open conversations on their lines, and a
 * comment on any line (its number is the button), sent at once or with the review.
 */
export function Changes({ pr, id }: { pr: PullRequest; id: string }) {
  const key = changesKey(pr);
  useEffect(() => {
    void loadChanges(pr);
  }, [key]);
  const talks = reviewThreads.value[pr.id];
  const unread = (pr.unresolvedThreads > 0 && !talks) || threadsStale(talks, pr);
  useEffect(() => {
    if (unread) void loadThreads(pr);
  }, [unread]);
  const entry = changes.value[pr.id];
  const files = entry?.files;
  const { placed: waiting, lost } = waitingInDiff(pr.id);
  const on = { threads: threadsInDiff(pr.id), waiting };
  let rows = 0;
  return (
    <div class="changes" aria-busy={entry?.loading}>
      {files && files.length > 1 && <FileIndex pr={pr} files={files} id={id} />}
      <div class="changes__files">
        {entry?.error && (
          <p role="alert">
            <strong>{t('couldNotLoad')}</strong> {entry.error}{' '}
            <Button size="sm" onClick={() => void loadChanges(pr, true)}>
              {t('tryAgain')}
            </Button>
          </p>
        )}
        {!files && !entry?.error && <Skeleton shape="rect" height={120} />}
        {files && lost.length > 0 && (
          <ul class="review-threads__list" aria-label={t('waitingInYourReview')}>
            {lost.map((comment) => (
              <WaitingComment key={comment} pr={pr} comment={comment} />
            ))}
          </ul>
        )}
        {files?.map((file, index) => {
          rows += file.rows.length;
          return (
            <FileChanges
              key={`${entry?.sha}:${file.path}`}
              id={`${id}-file-${index}`}
              pr={pr}
              file={file}
              on={on}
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
      </div>
    </div>
  );
}

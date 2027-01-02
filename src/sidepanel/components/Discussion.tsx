import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { formatRelativeTime } from '../../lib/time/relative';
import { discussions, loadDiscussion } from '../state/discussion';
import { GitHubHtml } from './GitHubHtml';
import { GitHubLink } from './GitHubLink';
import { Reactions } from './Reactions';
import { Button } from './ui/Button';
import { Skeleton } from './ui/Skeleton';
import './Discussion.css';

/** What the pull request is about, in its author's words; a long one is cut until asked for. */
export function Description({ pr, id }: { pr: PullRequest; id: string }) {
  useEffect(() => {
    void loadDiscussion(pr);
  }, [pr.updatedAt]);
  const entry = discussions.value[pr.id];
  const text = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  const [whole, setWhole] = useState(false);
  useLayoutEffect(() => {
    const box = text.current;
    setCut(box !== null && box.scrollHeight > box.clientHeight);
  }, [entry?.description, whole]);
  return (
    <section aria-labelledby={`${id}-description`}>
      <h3 class="pr-detail__label" id={`${id}-description`}>
        {t('description')}
      </h3>
      {entry?.error && (
        <p role="alert">
          <strong>{t('couldNotLoad')}</strong> {entry.error}{' '}
          <Button size="sm" onClick={() => void loadDiscussion(pr, true)}>
            {t('tryAgain')}
          </Button>
        </p>
      )}
      {entry?.description === undefined && !entry?.error && <Skeleton width="70%" />}
      {entry?.description === '' && <p class="pr-detail__hint">{t('noDescription')}</p>}
      {entry?.description && (
        <div class="pr-description" data-whole={whole} ref={text}>
          <GitHubHtml html={entry.description} url={pr.url} />
        </div>
      )}
      <Reactions to={entry?.reactable} />
      {cut && !whole && (
        <Button size="sm" class="pr-description__more" onClick={() => setWhole(true)}>
          {t('showAll')}
        </Button>
      )}
    </section>
  );
}

/** The comments and the messages of reviews, oldest first. Nothing when there are none. */
export function Discussion({ pr, id }: { pr: PullRequest; id: string }) {
  const entry = discussions.value[pr.id];
  if (!entry?.messages?.length) return null;
  return (
    <section aria-labelledby={`${id}-discussion`}>
      <h3 class="pr-detail__label" id={`${id}-discussion`}>
        {t('discussion')}
      </h3>
      {entry.complete === false && (
        <p class="pr-detail__hint">
          {t('someDetailsAreOnlyOnGitHub')}{' '}
          <GitHubLink href={pr.url}>{t('viewOnGitHub')}</GitHubLink>
        </p>
      )}
      <ol class="pr-discussion">
        {entry.messages.map(({ author, isBot, html, createdAt, url, reactable }) => (
          <li key={url} class="pr-discussion__message">
            <p class="pr-discussion__author">
              <strong>{author}</strong>{' '}
              <GitHubLink href={url}>{formatRelativeTime(createdAt)}</GitHubLink>
            </p>
            {isBot ? (
              // A bot's reports are long and seldom what one came to read.
              <details class="pr-detail__more">
                <summary>{t('message3')}</summary>
                <GitHubHtml html={html} url={url} />
              </details>
            ) : (
              <GitHubHtml html={html} url={url} />
            )}
            <Reactions to={reactable} />
          </li>
        ))}
      </ol>
    </section>
  );
}

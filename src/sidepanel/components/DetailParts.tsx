/** What the open card (`PullRequestDetails`) and the full page (`FullPageDetails`) share. */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { sendToBackground } from '../state/background';
import { loadDetail } from '../state/loadDetail';
import { detailKey, detailOf, details } from '../state/prDetail';
import { GitHubLink } from './GitHubLink';
import { AlertIcon, DotFillIcon, GitMergeIcon, InfoIcon, XIcon } from './icons';
import type { IconComponent } from './icons/Icon';
import { type MergeLine, mergeReadiness } from './mergeReadiness';
import { Button } from './ui/Button';
import type { Tone } from './ui/cx';
import { Skeleton } from './ui/Skeleton';
import './PullRequestDetails.css';

export interface PullRequestDetailsProps {
  pr: PullRequest;
  /** DOM id, which the card's expand button points at with `aria-controls`. */
  id: string;
}

/**
 * The detail of `pr`: read on mount and again when the PR changes; a changed head or changed
 * evidence is `waiting` until its detail is read.
 */
export function useDetail(pr: PullRequest) {
  const [refreshed, setRefreshed] = useState(false);
  const key = detailKey(pr);
  useEffect(() => {
    void loadDetail(pr);
    setRefreshed(false);
    let active = true;
    void sendToBackground({ type: 'refreshMergeState', prId: pr.id, headSha: pr.headSha }).finally(
      () => {
        if (active) setRefreshed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [key]);
  const error = details.value[pr.id]?.error;
  const { detail } = detailOf(pr);
  return { detail, error, waiting: !detail && !error, refreshed };
}
export type Detail = ReturnType<typeof useDetail>;

const LINE_ICONS: Partial<Record<Tone, IconComponent>> = {
  danger: XIcon,
  warning: AlertIcon,
  attention: DotFillIcon,
  done: GitMergeIcon,
};

/** A labelled block; the list inside it points at the label with `aria-labelledby={id}`. */
export function Group({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ComponentChildren;
}) {
  return (
    <div class="pr-detail__group">
      <p class="pr-detail__label" id={id}>
        {label}
      </p>
      {children}
    </div>
  );
}

/** What keeps it from merging and nothing else on the open card says. */
function MergeLines({ lines, pr }: { lines: MergeLine[]; pr: PullRequest }) {
  const untold = lines.filter(({ onCard }) => !onCard);
  if (untold.length === 0) return null;
  return (
    <ul class="pr-detail__list" aria-label={t('mergeStatus')}>
      {untold.map(({ tone, text, link }) => {
        const Icon = LINE_ICONS[tone] ?? InfoIcon;
        return (
          <li class="pr-detail__row" key={text}>
            <span class="pr-detail__icon" data-tone={tone}>
              <Icon size={12} />
            </span>
            <span class="pr-detail__text">
              {text === t('checkingMergeStatus') ? <span role="status">{text}</span> : text}
              {link && (
                <>
                  {' '}
                  · <GitHubLink href={pr.url}>{link}</GitHubLink>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function DetailSkeleton() {
  return (
    <div class="pr-detail__skeleton" aria-hidden="true">
      <Skeleton width="70%" />
      <Skeleton width="55%" />
    </div>
  );
}

/** What keeps it from merging, what could not be read, and that the rest is on its way. */
export function DetailNotes({
  pr,
  detail: { detail, error, waiting, refreshed },
}: {
  pr: PullRequest;
  detail: Detail;
}) {
  return (
    <>
      <MergeLines lines={mergeReadiness(pr, detail, refreshed)} pr={pr} />
      {pr.incomplete?.length || detail?.warnings?.length ? (
        <p class="pr-detail__freshness" role="note">
          {t('someDetailsAreOnlyOnGitHub')}{' '}
          <GitHubLink href={pr.url}>{t('viewOnGitHub')}</GitHubLink>
        </p>
      ) : null}
      {error && (
        <p class="pr-detail__error" role="alert">
          <AlertIcon size={16} />
          <span>{error}</span>
          <Button size="sm" onClick={() => void loadDetail(pr)}>
            {t('tryAgain')}
          </Button>
        </p>
      )}
      {waiting && (
        <span class="sr-only" role="status">
          {t('loadingChecksAndReviewers')}
        </span>
      )}
    </>
  );
}

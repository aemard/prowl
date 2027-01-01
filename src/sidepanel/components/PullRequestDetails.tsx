import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { sendToBackground } from '../state/background';
import { wide } from '../state/fullPage';
import { loadDetail } from '../state/loadDetail';
import { prRef } from '../state/prActions';
import { detailKey, detailOf, details } from '../state/prDetail';
import { settings } from '../state/store';
import { Actions } from './Actions';
import { Changes } from './Changes';
import { Deployments } from './Deployments';
import { Description, Discussion } from './Discussion';
import type { LinePlace } from './FileIndex';
import { GitHubButtonLink, GitHubLink } from './GitHubLink';
import { AlertIcon, DotFillIcon, GitMergeIcon, InfoIcon, XIcon } from './icons';
import type { IconComponent } from './icons/Icon';
import { LocalAi } from './LocalAi';
import { MaintenanceActions } from './MaintenanceActions';
import { MergeAction } from './MergeAction';
import { type MergeLine, mergeReadiness } from './mergeReadiness';
import { Checks, Reviewers } from './PullRequestDetailLists';
import { ReviewActions } from './ReviewActions';
import { ReviewThreads } from './ReviewThreads';
import { Button } from './ui/Button';
import type { Tone } from './ui/cx';
import { Skeleton } from './ui/Skeleton';
import './PullRequestDetails.css';

const LINE_ICONS: Partial<Record<Tone, IconComponent>> = {
  danger: XIcon,
  warning: AlertIcon,
  attention: DotFillIcon,
  done: GitMergeIcon,
};

/** A labelled block; the list inside it points at the label with `aria-labelledby={id}`. */
function Group({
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

function DetailSkeleton() {
  return (
    <div class="pr-detail__skeleton" aria-hidden="true">
      <Skeleton width="70%" />
      <Skeleton width="55%" />
    </div>
  );
}

export interface PullRequestDetailsProps {
  pr: PullRequest;
  /** DOM id, which the card's expand button points at with `aria-controls`. */
  id: string;
}

/**
 * What an expanded card shows, and the full page's overview: the actions on the PR (review, comment, merge) and what keeps it
 * from merging that the card does not say elsewhere, both at once from the list's own data; then,
 * once `ProwlPullRequestDetail` has loaded, its checks (failed first, with links), conversations
 * and reviewers. Loads on mount and again when the PR changes; a changed head or changed evidence shows a loading state until its detail is read.
 */
function Overview({ pr, id }: PullRequestDetailsProps) {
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

  const entry = details.value[pr.id];
  const { detail } = detailOf(pr);
  const waiting = !detail && !entry?.error;
  return (
    <>
      <fieldset class="pr-actions" aria-label={t('actionsFor2', String(pr.number))}>
        <MergeAction pr={pr} placement="merge" />
        <MaintenanceActions pr={pr} />
        <ReviewActions pr={pr} />
        <MergeAction pr={pr} placement="auto" />
        {/* The full page has the changes: its link is for the rest. */}
        <GitHubButtonLink href={wide.value ? pr.url : `${pr.url}/files`}>
          {t(wide.value ? 'viewOnGitHub' : 'viewChangesOnGitHub')}
        </GitHubButtonLink>
      </fieldset>
      <MergeLines lines={mergeReadiness(pr, detail, refreshed)} pr={pr} />
      {pr.incomplete?.length || detail?.warnings?.length ? (
        <p class="pr-detail__freshness" role="note">
          {t('someDetailsAreOnlyOnGitHub')}{' '}
          <GitHubLink href={pr.url}>{t('viewOnGitHub')}</GitHubLink>
        </p>
      ) : null}
      {wide.value && <Description pr={pr} id={id} />}
      {entry?.error && (
        <p class="pr-detail__error" role="alert">
          <AlertIcon size={16} />
          <span>{entry.error}</span>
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
      {(detail || waiting) && (
        <>
          <Group id={`${id}-checks`} label={t('checks')}>
            {detail ? (
              <Checks
                pr={pr}
                checks={detail.checks}
                total={detail.checksTotal}
                labelledBy={`${id}-checks`}
              />
            ) : (
              <DetailSkeleton />
            )}
          </Group>
          {settings.value.localAi && <LocalAi pr={pr} />}
          {detail?.deployments && (
            <Deployments deployments={detail.deployments} id={`${id}-deployments`} />
          )}
          <ReviewThreads pr={pr} id={id} required={detail?.requiresConversationResolution} />
          <Group id={`${id}-reviewers`} label={t('reviewers')}>
            {detail ? (
              <Reviewers reviewers={detail.reviewers} labelledBy={`${id}-reviewers`} />
            ) : (
              <DetailSkeleton />
            )}
          </Group>
        </>
      )}
      {wide.value && <Discussion pr={pr} id={id} />}
    </>
  );
}

const VIEWS = [
  ['overview', t('overview')],
  ['changes', t('changes')],
  ['actions', t('actions')],
] as const;
type View = (typeof VIEWS)[number][0];

/** The sides of a pull request on the full page. Arrow keys go from one to the next. */
function Views({
  id,
  label,
  view,
  onView,
}: {
  id: string;
  label: string;
  view: View;
  onView: (view: View) => void;
}) {
  return (
    <div class="pr-views" role="tablist" aria-label={label}>
      {VIEWS.map(([name, label], index) => (
        <button
          key={name}
          type="button"
          role="tab"
          id={`${id}-${name}-tab`}
          class="pr-views__tab"
          aria-selected={view === name}
          aria-controls={`${id}-view`}
          tabIndex={view === name ? 0 : -1}
          onClick={() => onView(name)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            event.stopPropagation();
            const step = event.key === 'ArrowRight' ? 1 : VIEWS.length - 1;
            const [other] = VIEWS[(index + step) % VIEWS.length] ?? VIEWS[0];
            onView(other);
            document.getElementById(`${id}-${other}-tab`)?.focus();
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * The open card. On the full page, a heading and three views: the overview, the changes, which
 * take the room of the list (`FullPage.css`), and the checks.
 */
export function PullRequestDetails({ pr, id }: PullRequestDetailsProps) {
  const [view, setView] = useState<View>('overview');
  const [goTo, setGoTo] = useState<LinePlace>();
  const pane = useRef<HTMLDivElement>(null);
  if (!wide.value)
    return (
      <div id={id} class="pr-detail">
        <Overview pr={pr} id={id} />
      </div>
    );
  return (
    <div id={id} class="pr-detail" data-view={view} ref={pane}>
      <div>
        <p class="pr-detail__where">
          {pr.repo.nameWithOwner}#{pr.number} · {pr.headRefName} → {pr.baseRefName}
        </p>
        <h2 class="pr-detail__title">{pr.title}</h2>
      </div>
      <div class="pr-detail__bar">
        <Views
          id={id}
          label={prRef(pr)}
          view={view}
          onView={(next) => {
            setGoTo(undefined);
            setView(next);
            pane.current?.scrollTo(0, 0);
          }}
        />
        {view === 'changes' && (
          <fieldset class="pr-actions" aria-label={t('actionsFor2', String(pr.number))}>
            <ReviewActions pr={pr} />
          </fieldset>
        )}
      </div>
      <div
        id={`${id}-view`}
        class="pr-detail__view"
        role="tabpanel"
        aria-labelledby={`${id}-${view}-tab`}
      >
        {view === 'overview' && <Overview pr={pr} id={id} />}
        {view === 'changes' && <Changes pr={pr} goTo={goTo} />}
        {view === 'actions' && (
          <Actions
            pr={pr}
            id={id}
            onLine={(place) => {
              setGoTo(place);
              setView('changes');
            }}
          />
        )}
      </div>
    </div>
  );
}

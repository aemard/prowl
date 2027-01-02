import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { sameLogin } from '../../lib/login';
import type { PullRequest } from '../../lib/model';
import { aboutOpen, listFolded, pageView, shownPr } from '../state/fullPage';
import { prRef } from '../state/prActions';
import { auth, settings } from '../state/store';
import { Actions } from './Actions';
import { Changes } from './Changes';
import { Deployments } from './Deployments';
import {
  type Detail,
  DetailNotes,
  DetailSkeleton,
  Group,
  type PullRequestDetailsProps,
  useDetail,
} from './DetailParts';
import { Description, Discussion } from './Discussion';
import type { LinePlace } from './FileIndex';
import { GitHubButtonLink } from './GitHubLink';
import { InfoIcon, SidebarCollapseIcon, SidebarExpandIcon } from './icons';
import { LocalAi } from './LocalAi';
import { MaintenanceActions } from './MaintenanceActions';
import { MergeAction } from './MergeAction';
import { PrMenu } from './PrMenu';
import { CardChips } from './PullRequestCardParts';
import { Reviewers } from './PullRequestDetailLists';
import { pullRequestStatuses } from './prStatus';
import { ReviewActions } from './ReviewActions';
import { ReviewThreads } from './ReviewThreads';
import { Button } from './ui/Button';
import { IconButton } from './ui/IconButton';
import { useNow } from './useNow';
import './FullPageDetails.css';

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

/** Which pull request, in one line, with the way to fold the list and its menu. */
function Heading({ pr }: { pr: PullRequest }) {
  const now = useNow(60_000);
  const folded = listFolded.value;
  return (
    <div>
      <div class="pr-page__line">
        <IconButton
          size="sm"
          label={t(folded ? 'showList' : 'hideList')}
          aria-pressed={folded}
          onClick={() => {
            listFolded.value = !folded;
          }}
        >
          {folded ? <SidebarCollapseIcon /> : <SidebarExpandIcon />}
        </IconButton>
        <p class="pr-page__where">
          {pr.repo.nameWithOwner}#{pr.number} · {pr.headRefName} → {pr.baseRefName}
        </p>
        <CardChips
          statuses={pullRequestStatuses(pr)}
          refreshingMerge={false}
          teamRequest={undefined}
        />
        <PrMenu pr={pr} now={now} />
      </div>
      <h2 class="pr-page__title">{pr.title}</h2>
    </div>
  );
}

/**
 * The facts around the pull request, beside it: who reviews it, what keeps it from merging, where
 * it is deployed, and the actions that are not reviewing. Only there when asked for.
 */
function About({ pr, id, read, mine }: PullRequestDetailsProps & { read: Detail; mine: boolean }) {
  const { detail, error } = read;
  return (
    <aside class="pr-about" id={`${id}-about`} aria-label={t('about')}>
      <DetailNotes pr={pr} detail={read} />
      <Group id={`${id}-reviewers`} label={t('reviewers')}>
        {detail ? (
          <Reviewers reviewers={detail.reviewers} labelledBy={`${id}-reviewers`} />
        ) : (
          !error && <DetailSkeleton />
        )}
      </Group>
      {detail?.deployments && (
        <Deployments deployments={detail.deployments} id={`${id}-deployments`} />
      )}
      {pr.labels.length > 0 && (
        <ul
          class="pr-about__labels"
          aria-label={t('labels', pr.labels.map(({ name }) => name).join(t('listSeparator')))}
        >
          {pr.labels.map(({ name, color }) => (
            <li key={name} class="pr-label" style={{ '--label-color': `#${color}` }}>
              {name}
            </li>
          ))}
        </ul>
      )}
      {settings.value.localAi && <LocalAi pr={pr} />}
      <div class="pr-actions">
        {!mine && <MergeAction pr={pr} placement="merge" />}
        <MaintenanceActions pr={pr} />
        <MergeAction pr={pr} placement="auto" />
        <GitHubButtonLink href={pr.url}>{t('viewOnGitHub')}</GitHubButtonLink>
      </div>
    </aside>
  );
}

/** The views, and what one comes to do: review it, or merge one's own. */
function Bar({
  pr,
  id,
  mine,
  view,
  onView,
}: PullRequestDetailsProps & { mine: boolean; view: View; onView: (view: View) => void }) {
  return (
    <div class="pr-page__bar">
      <Views id={id} label={prRef(pr)} view={view} onView={onView} />
      <fieldset class="pr-actions" aria-label={t('actionsFor2', String(pr.number))}>
        <ReviewActions pr={pr} />
        {mine && <MergeAction pr={pr} placement="merge" />}
        <Button
          size="sm"
          variant="ghost"
          icon={<InfoIcon size={12} />}
          aria-expanded={aboutOpen.value}
          aria-controls={aboutOpen.value ? `${id}-about` : undefined}
          onClick={() => {
            aboutOpen.value = !aboutOpen.value;
          }}
        >
          {t('about')}
        </Button>
      </fieldset>
    </div>
  );
}

/**
 * The open pull request on the full page: its overview, its changes, for which the list folds,
 * and its checks. Everything else about it waits behind "About".
 */
export function FullPageDetails({ pr, id }: PullRequestDetailsProps) {
  const view: View = pageView.value?.id === pr.id ? pageView.value.view : 'overview';
  const [goTo, setGoTo] = useState<LinePlace>();
  const pane = useRef<HTMLDivElement>(null);
  const read = useDetail(pr);
  const mine = sameLogin(pr.author?.login, auth.value?.viewer.login ?? '');
  const show = (next: View, place?: LinePlace) => {
    setGoTo(place);
    pageView.value = { id: pr.id, view: next };
    listFolded.value = next === 'changes';
    pane.current?.scrollTo(0, 0);
  };
  useLayoutEffect(() => {
    shownPr.value = pr;
  }, [pr]);
  // Another pull request opens on its overview, chosen from the list. This one opens where it was
  // when its card left the list.
  useEffect(() => {
    if (view === 'changes') listFolded.value = true;
    return () => {
      listFolded.value = false;
    };
  }, []);
  return (
    <div id={id} class="pr-detail pr-page" data-view={view} ref={pane}>
      <Heading pr={pr} />
      <Bar pr={pr} id={id} mine={mine} view={view} onView={show} />
      <div class="pr-page__body">
        <div
          id={`${id}-view`}
          class="pr-page__view"
          role="tabpanel"
          aria-labelledby={`${id}-${view}-tab`}
        >
          {view === 'overview' && (
            <>
              <Description pr={pr} id={id} />
              <ReviewThreads
                pr={pr}
                id={id}
                required={read.detail?.requiresConversationResolution}
              />
              <Discussion pr={pr} id={id} />
            </>
          )}
          {view === 'changes' && <Changes pr={pr} goTo={goTo} />}
          {view === 'actions' && (
            <Actions pr={pr} id={id} onLine={(place) => show('changes', place)} />
          )}
        </div>
        {aboutOpen.value && <About pr={pr} id={id} read={read} mine={mine} />}
      </div>
    </div>
  );
}

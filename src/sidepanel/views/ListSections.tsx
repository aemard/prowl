import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { activityKey } from '../../lib/activity';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { sectionLabel } from '../../lib/sectionLabel';
import { listItems, stackMembers } from '../../lib/stacks';
import { isMuted, isSeen, isSnoozed } from '../../lib/storage/prLocal';
import { formatDuration } from '../../lib/time/relative';
import { AlertIcon, ArchiveIcon, ClockIcon, EyeClosedIcon } from '../components/icons';
import { lazy } from '../components/lazy';
import { PullRequestCard } from '../components/PullRequestCard';
import { newsSince } from '../components/prNews';
import { RepoGroup } from '../components/RepoGroup';
import { SectionCoverageNotice } from '../components/SectionCoverageNotice';
import { SleepingCat } from '../components/SleepingCat';
import { Button, ButtonLink } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { withDetailFacts } from '../state/prDetail';
import { settingsHref } from '../state/router';
import { pollState, settings } from '../state/store';
import {
  foldKey,
  type LoadedListData,
  pullRequestsOf,
  setInactiveFoldOpen,
  toggleFolded,
} from './ListState';
import { KINDS } from './sectionKinds';

// Not every list has a stack: it loads on first use, out of the startup chunk.
const StackItem = lazy(() => import('../components/StackItem').then((m) => m.StackItem));

export function ListCard({
  pr,
  data,
  grouped = false,
  inactive = false,
  snoozed = false,
  followed = true,
  kept = false,
}: {
  pr: PullRequest;
  data: LoadedListData;
  grouped?: boolean;
  inactive?: boolean;
  snoozed?: boolean;
  /** In a section. A search also finds others, which are never new to the viewer. */
  followed?: boolean;
  /** Not in the list, beside it (`KeptCard`). */
  kept?: boolean;
}) {
  const unseen = followed && !snoozed && !isSeen(data.local, pr.id, pr.updatedAt, activityKey(pr));
  const news = unseen ? newsSince(pr, data.local.seenFacts?.[pr.id], data.snap.viewer.login) : [];
  // What the card's expanded detail read since the poll wins over the list (the merge queue).
  const known = withDetailFacts(pr);
  return (
    <PullRequestCard
      pr={known}
      activity={data.activity[pr.id]}
      now={data.now}
      unseen={unseen}
      news={news}
      muted={settings.value.notifications.enabled && isMuted(data.local, pr.id)}
      teams={data.snap.teamRequests?.[pr.id]}
      grouped={grouped}
      inactive={inactive}
      kept={kept}
      snoozedUntil={snoozed ? data.local.snoozed[pr.id] : undefined}
    />
  );
}

function ShownRequests({ data }: { data: LoadedListData }) {
  const { shown, selected, grouped, groups, isFolded } = data;
  const card = (pr: PullRequest) => <ListCard key={pr.id} pr={pr} data={data} grouped={grouped} />;
  // The stack's own header names the repository.
  const member = (pr: PullRequest) => <ListCard key={pr.id} pr={pr} data={data} grouped />;
  // A GitHub stack is one item holding its members; any other PR is a card of its own.
  const items = (prs: PullRequest[]) =>
    listItems(prs).map((item) =>
      item.kind === 'pr' ? (
        card(item.pr)
      ) : (
        <StackItem
          key={item.id}
          members={stackMembers(Object.values(data.snap.pullRequests), item.id)}
          shown={item.members}
          card={member}
        />
      ),
    );
  return (
    shown.length > 0 && (
      <ul class="pr-list" aria-label={t('pullRequests2', sectionLabel(selected))}>
        {grouped
          ? groups.map(({ repo, prs }) => (
              <RepoGroup
                key={repo}
                repo={repo}
                count={prs.length}
                expanded={!isFolded(repo)}
                onToggle={() => toggleFolded(foldKey(selected.id, repo))}
              >
                {items(prs)}
              </RepoGroup>
            ))
          : items(shown)}
      </ul>
    )
  );
}

/**
 * PRs set aside at the end of a section, behind a counted toggle; flat even when the list groups
 * by repository (each card names its repository).
 */
function ListFold({
  kind,
  icon,
  label,
  title,
  listLabel,
  open,
  setOpen,
  children,
}: {
  kind: 'inactive' | 'snoozed';
  icon: ComponentChildren;
  label: string;
  title?: string;
  listLabel: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  children: ComponentChildren;
}) {
  return (
    <div class="list__aside">
      <Button
        class="list__aside-toggle"
        data-fold={kind}
        size="sm"
        variant="ghost"
        icon={icon}
        title={title}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label}
      </Button>
      {open && (
        <ul class="pr-list" aria-label={listLabel}>
          {children}
        </ul>
      )}
    </div>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** "30 days", the setting's span in words. */
const inactiveSpan = (data: LoadedListData) => formatDuration(data.inactiveAfterDays * DAY_MS);

function InactiveRequests({ data }: { data: LoadedListData }) {
  const { inactive, selected, inactiveOpen } = data;
  return (
    inactive.length > 0 && (
      <ListFold
        kind="inactive"
        icon={<ArchiveIcon size={12} />}
        label={t('inactiveCount', inactive.length)}
        title={t('noActivityFor', inactiveSpan(data))}
        listLabel={t('inactivePullRequests', sectionLabel(selected), inactiveSpan(data))}
        open={inactiveOpen}
        setOpen={(open) => setInactiveFoldOpen(selected.id, open)}
      >
        {inactive.map((pr) => (
          <ListCard key={pr.id} pr={pr} data={data} inactive />
        ))}
      </ListFold>
    )
  );
}

function SnoozedRequests({
  data,
  open,
  setOpen,
}: {
  data: LoadedListData;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const { snoozed, selected } = data;
  return (
    snoozed.length > 0 && (
      <ListFold
        kind="snoozed"
        icon={<ClockIcon size={12} />}
        label={t('snoozedCount', snoozed.length)}
        listLabel={t('snoozedPullRequests', sectionLabel(selected))}
        open={open}
        setOpen={setOpen}
      >
        {snoozed.map((pr) => (
          <ListCard key={pr.id} pr={pr} data={data} snoozed />
        ))}
      </ListFold>
    )
  );
}

function EmptySection({ data }: { data: LoadedListData }) {
  const { shown, inactive, snoozed, snap, selected } = data;
  if (
    shown.length + inactive.length + snoozed.length > 0 ||
    snap.sectionErrors?.[selected.id] !== undefined ||
    searching(data)
  )
    return null;
  // Someone asked only through a team would take the empty list for all there is.
  const teamsOff =
    selected.kind === 'review_requested' &&
    !data.enabled.some(({ kind }) => kind === 'team_review_requested');
  return (
    <EmptyState
      art={<SleepingCat />}
      title={t(teamsOff ? 'noPullRequests' : 'nothingToDo')}
      description={teamsOff ? t('reviewEmptyTeamsOff') : KINDS[selected.kind].empty}
      action={
        teamsOff && <ButtonLink href={settingsHref('sections')}>{t('openSettings')}</ButtonLink>
      }
    />
  );
}

export function SectionContent({ data }: { data: LoadedListData }) {
  const [snoozedOpen, setSnoozedOpen] = useState(false);
  const matches = data.shown.length + data.inactive.length + data.snoozed.length;
  const setAside =
    data.shown.length === 0 &&
    data.inactive.length === 0 &&
    matches > 0 &&
    !snoozedOpen &&
    pullRequestsOf(data.snap, data.selected).every((pr) => isSnoozed(data.local, pr.id, data.now));
  const error = data.snap.sectionErrors?.[data.selected.id];
  const coverage = data.snap.sectionCoverage?.[data.selected.id];
  return (
    <>
      {searching(data) && (
        <p class="list__notice" role="status">
          {t('searchingSection', sectionLabel(data.selected))}
        </p>
      )}
      {error !== undefined && (
        <p class="list__notice">
          <AlertIcon size={16} />
          <span>
            {t(
              coverage?.partial ? 'sectionPartialResults' : 'sectionLoadError',
              sectionLabel(data.selected),
              error,
            )}
          </span>
        </p>
      )}
      {coverage && (
        <SectionCoverageNotice
          coverage={coverage}
          count={pullRequestsOf(data.snap, data.selected).length}
        />
      )}
      {setAside && !searching(data) && (
        <EmptyState
          icon={<EyeClosedIcon size={24} />}
          title={t('allLoadedPullRequestsAreSnoozed')}
          description={t('theyReturnHereWhenTheSnoozeEnds')}
          action={
            <Button
              onClick={() => {
                setSnoozedOpen(true);
                // Keep keyboard focus on the fold after the empty-state button disappears.
                document.querySelector<HTMLElement>('[data-fold="snoozed"]')?.focus();
              }}
            >
              {t('showSnoozed')}
            </Button>
          }
        />
      )}
      {data.shown.length === 0 && data.inactive.length > 0 && (
        <p class="list__notice list__notice--neutral">
          <ArchiveIcon size={16} />
          <span>{t('noActivityInLoaded', inactiveSpan(data))}</span>
        </p>
      )}
      <ShownRequests data={data} />
      <InactiveRequests data={data} />
      <SnoozedRequests data={data} open={snoozedOpen} setOpen={setSnoozedOpen} />
      <EmptySection data={data} />
    </>
  );
}

function searching(data: LoadedListData) {
  return (
    pollState.value?.inFlight === true &&
    (data.snap.sectionsPending?.includes(data.selected.id) ||
      (!(data.selected.id in data.snap.sections) && !data.snap.sectionErrors?.[data.selected.id]))
  );
}

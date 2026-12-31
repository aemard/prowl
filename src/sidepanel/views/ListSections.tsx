import type { ComponentChildren, RefObject } from 'preact';
import { activityKey } from '../../lib/activity';
import { formatNumber, t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { sectionLabel } from '../../lib/sectionLabel';
import { listItems, stackMembers } from '../../lib/stacks';
import { isMuted, isSeen, isSnoozed } from '../../lib/storage/prLocal';
import { formatDuration } from '../../lib/time/relative';
import { AlertIcon, ArchiveIcon, ClockIcon, EyeClosedIcon, SearchIcon } from '../components/icons';
import { lazy } from '../components/lazy';
import { PullRequestCard } from '../components/PullRequestCard';
import { newsSince } from '../components/prNews';
import { RepoGroup } from '../components/RepoGroup';
import { SectionCoverageNotice } from '../components/SectionCoverageNotice';
import { SleepingCat } from '../components/SleepingCat';
import { Button, ButtonLink } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { selectSection } from '../state/listContext';
import { withDetailFacts } from '../state/prDetail';
import { settingsHref } from '../state/router';
import { pollState, settings } from '../state/store';
import {
  filterQuery,
  foldKey,
  INACTIVE,
  type LoadedListData,
  matchCount,
  pullRequestsOf,
  SNOOZED,
  setFoldOpen,
  toggleFolded,
} from './ListState';
import { KINDS } from './sectionKinds';

// Not every list has a stack: it loads on first use, out of the startup chunk.
const StackItem = lazy(() => import('../components/StackItem').then((m) => m.StackItem));

function ListCard({
  pr,
  data,
  grouped = false,
  inactive = false,
  snoozed = false,
}: {
  pr: PullRequest;
  data: LoadedListData;
  grouped?: boolean;
  inactive?: boolean;
  snoozed?: boolean;
}) {
  const unseen = !snoozed && !isSeen(data.local, pr.id, pr.updatedAt, activityKey(pr));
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
      snoozedUntil={snoozed ? data.local.snoozed[pr.id] : undefined}
    />
  );
}

function ShownRequests({ data }: { data: LoadedListData }) {
  const { shown, selected, grouped, groups, isFolded, filtering } = data;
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
                onToggle={() =>
                  // Under a filter the groups start open, and folding one is not for keeps.
                  filtering
                    ? setFoldOpen(selected.id, repo, isFolded(repo))
                    : void toggleFolded(foldKey(selected.id, repo))
                }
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
  listLabel,
  open,
  setOpen,
  children,
}: {
  kind: 'inactive' | 'snoozed';
  icon: ComponentChildren;
  label: string;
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
        label={t('noActivityForCount', inactiveSpan(data), inactive.length)}
        listLabel={t('inactivePullRequests', sectionLabel(selected), inactiveSpan(data))}
        open={inactiveOpen}
        setOpen={(open) => setFoldOpen(selected.id, INACTIVE, open)}
      >
        {inactive.map((pr) => (
          <ListCard key={pr.id} pr={pr} data={data} inactive />
        ))}
      </ListFold>
    )
  );
}

function SnoozedRequests({ data }: { data: LoadedListData }) {
  const { snoozed, selected, snoozedOpen } = data;
  return (
    snoozed.length > 0 && (
      <ListFold
        kind="snoozed"
        icon={<ClockIcon size={12} />}
        label={t('snoozedCount', snoozed.length)}
        listLabel={t('snoozedPullRequests', sectionLabel(selected))}
        open={snoozedOpen}
        setOpen={(open) => setFoldOpen(selected.id, SNOOZED, open)}
      >
        {snoozed.map((pr) => (
          <ListCard key={pr.id} pr={pr} data={data} snoozed />
        ))}
      </ListFold>
    )
  );
}

/** Where else the filter matches, and the way out of it. */
function FilterActions({
  data,
  filterInput,
}: {
  data: LoadedListData;
  filterInput: RefObject<HTMLElement>;
}) {
  const elsewhere = data.enabled.filter(({ id }) => matchCount(data, id) > 0);
  // The button pressed goes away with the empty state: the filter takes the focus.
  const act = (action: () => void) => () => {
    action();
    filterInput.current?.focus();
  };
  return (
    <div class="list__filter-actions">
      {elsewhere.map((section) => (
        <Button key={section.id} onClick={act(() => void selectSection(section.id))}>
          {t('matchesInSection', formatNumber(matchCount(data, section.id)), sectionLabel(section))}
        </Button>
      ))}
      <Button
        variant={elsewhere.length > 0 ? 'ghost' : 'secondary'}
        onClick={act(() => {
          filterQuery.value = '';
        })}
      >
        {t('clearFilter')}
      </Button>
    </div>
  );
}

function EmptySection({
  data,
  filterInput,
}: {
  data: LoadedListData;
  filterInput: RefObject<HTMLElement>;
}) {
  const { shown, inactive, snoozed, snap, selected, query } = data;
  if (
    shown.length + inactive.length + snoozed.length > 0 ||
    snap.sectionErrors?.[selected.id] !== undefined ||
    searching(data)
  )
    return null;
  // Empty only because of the filter: the section itself has pull requests.
  const filteredOut = pullRequestsOf(snap, selected).length > 0;
  // Someone asked only through a team would take the empty list for all there is.
  const teamsOff =
    selected.kind === 'review_requested' &&
    !data.enabled.some(({ kind }) => kind === 'team_review_requested');
  return (
    <EmptyState
      icon={filteredOut && <SearchIcon size={24} />}
      art={!filteredOut && <SleepingCat />}
      title={t(filteredOut ? 'noMatches' : teamsOff ? 'noPullRequests' : 'nothingToDo')}
      description={
        filteredOut
          ? t(
              snap.sectionCoverage?.[selected.id]?.hasMore
                ? 'nothingInLoadedMatches'
                : 'nothingInMatches',
              sectionLabel(selected),
              query.trim(),
            )
          : teamsOff
            ? t('reviewEmptyTeamsOff')
            : KINDS[selected.kind].empty
      }
      action={
        filteredOut ? (
          <FilterActions data={data} filterInput={filterInput} />
        ) : teamsOff ? (
          <ButtonLink href={settingsHref('sections')}>{t('openSettings')}</ButtonLink>
        ) : undefined
      }
    />
  );
}

export function SectionContent({
  data,
  filterInput,
}: {
  data: LoadedListData;
  filterInput: RefObject<HTMLElement>;
}) {
  const matches = data.shown.length + data.inactive.length + data.snoozed.length;
  const setAside =
    data.shown.length === 0 &&
    data.inactive.length === 0 &&
    matches > 0 &&
    !data.snoozedOpen &&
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
                setFoldOpen(data.selected.id, SNOOZED, true);
                // Keep keyboard focus on the fold after the empty-state button disappears.
                filterInput.current
                  ?.closest('.list')
                  ?.querySelector<HTMLElement>('[data-fold="snoozed"]')
                  ?.focus();
              }}
            >
              {t('showSnoozed')}
            </Button>
          }
        />
      )}
      {data.shown.length === 0 && data.inactive.length > 0 && !data.query.trim() && (
        <p class="list__notice list__notice--neutral">
          <ArchiveIcon size={16} />
          <span>{t('noActivityInLoaded', inactiveSpan(data))}</span>
        </p>
      )}
      <ShownRequests data={data} />
      <InactiveRequests data={data} />
      <SnoozedRequests data={data} />
      <EmptySection data={data} filterInput={filterInput} />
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

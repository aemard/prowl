import type { RefObject } from 'preact';
import { useId, useRef } from 'preact/hooks';
import { formatNumber, t } from '../../lib/i18n';
import { sectionLabel } from '../../lib/sectionLabel';
import { AlertIcon, InboxIcon, SearchIcon } from '../components/icons';
import { NotifyOffer } from '../components/NotifyOffer';
import { panelId, SectionTabs } from '../components/SectionTabs';
import { StatusBanner } from '../components/StatusBanner';
import { Badge } from '../components/ui/Badge';
import { Button, ButtonLink } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { useKeepFocus } from '../components/ui/focus';
import { Skeleton } from '../components/ui/Skeleton';
import { TextField } from '../components/ui/TextField';
import { selectSection } from '../state/listContext';
import { settingsHref } from '../state/router';
import { pollState } from '../state/store';
import { SectionContent } from './ListSections';
import {
  filterQuery,
  type LoadedListData,
  needsYouOnly,
  pullRequestsOf,
  useListData,
  useListVisibility,
} from './ListState';
import { KINDS } from './sectionKinds';
import './List.css';

export {
  activeSectionId,
  filterQuery,
  foldedGroups,
  LIST_RENDERED_MARK,
} from './ListState';

function ListSkeleton() {
  return (
    <div
      class="list__skeleton"
      aria-busy="true"
      aria-label={t('loadingPullRequests')}
      role="status"
    >
      {[0, 1, 2, 3].map((row) => (
        <div class="list__skeleton-row" key={row}>
          <div class="list__skeleton-head">
            <Skeleton shape="circle" width={16} />
            <Skeleton width="45%" />
          </div>
          <Skeleton width={row % 2 ? '70%' : '92%'} />
          <div class="list__skeleton-chips">
            <Skeleton shape="rect" width={72} height={20} />
            <Skeleton shape="rect" width={96} height={20} />
          </div>
        </div>
      ))}
    </div>
  );
}

function NoSections() {
  return (
    <>
      <StatusBanner />
      <EmptyState
        icon={<InboxIcon size={24} />}
        title={t('noSectionsTurnedOn')}
        description={t('chooseWhichPullRequestsProwlFollowsInSettings')}
        action={<ButtonLink href={settingsHref('sections')}>{t('openSettings')}</ButtonLink>}
      />
    </>
  );
}

function LoadingList() {
  const failure = pollState.value;
  // The banner has the reason and the way out (retry, re-authenticate).
  return (
    <>
      <StatusBanner />
      {failure?.lastError && !failure.inFlight ? (
        <EmptyState
          icon={<AlertIcon size={24} />}
          title={t('couldNotLoadPullRequests')}
          description={t('nothingHasBeenFetchedYetTheNoticeAboveSays')}
        />
      ) : (
        <ListSkeleton />
      )}
    </>
  );
}

/**
 * Shows what the toolbar icon's number counts, and only that. Turned on in a section that has none,
 * it opens the first one that does.
 */
function NeedsYouToggle({ data }: { data: LoadedListData }) {
  const { needsYou, enabled, snap, selected } = data;
  const pressed = needsYouOnly.value;
  if (needsYou.length === 0 && !pressed) return null;
  const holds = ({ id }: { id: string }) =>
    snap.sections[id]?.some((pr) => needsYou.includes(pr)) === true;
  return (
    <Button
      class="list__needs-you"
      aria-pressed={pressed}
      onClick={() => {
        needsYouOnly.value = !pressed;
        const first = enabled.find(holds);
        if (!pressed && first && !holds(selected)) void selectSection(first.id);
      }}
    >
      {t('needsYouFilter')}{' '}
      <Badge size="sm" tone={pressed ? 'accent' : 'neutral'}>
        {formatNumber(needsYou.length)}
      </Badge>
    </Button>
  );
}

function QuickFilter({ input, data }: { input: RefObject<HTMLElement>; data: LoadedListData }) {
  return (
    <div class="list__filter">
      <TextField
        label={t('filterPullRequests')}
        hideLabel
        type="search"
        icon={<SearchIcon />}
        placeholder={t('filterByTitleRepoAuthorOrLabel')}
        value={filterQuery.value}
        onValueChange={(value) => {
          filterQuery.value = value;
        }}
        autoComplete="off"
        spellcheck={false}
        inputRef={input}
      />
      <NeedsYouToggle data={data} />
    </div>
  );
}

function sectionTabs(data: LoadedListData) {
  return data.enabled.map((section) => {
    const { icon: Icon, short } = KINDS[section.kind];
    return {
      id: section.id,
      label: short ?? sectionLabel(section),
      fullLabel: sectionLabel(section),
      icon: <Icon />,
      count: data.parts.get(section.id)?.shown.length ?? 0,
      failed: data.snap.sectionErrors?.[section.id] !== undefined,
    };
  });
}

function LoadedList({
  data,
  panel,
  filterInput,
  idPrefix,
}: {
  data: LoadedListData;
  panel: RefObject<HTMLDivElement>;
  filterInput: RefObject<HTMLElement>;
  idPrefix: string;
}) {
  const tabs = sectionTabs(data);
  const anyPullRequests = data.enabled.some(
    (section) => pullRequestsOf(data.snap, section).length > 0,
  );
  // A lone section has no tabs. The panel is named by the section's full name rather than by its
  // tab, which is not there when the section is under "More".
  const panelProps =
    tabs.length > 1 ? { role: 'tabpanel' as const, 'aria-label': sectionLabel(data.selected) } : {};
  return (
    <div class="list">
      {anyPullRequests && <QuickFilter input={filterInput} data={data} />}
      <StatusBanner />
      <NotifyOffer />
      {/* Fixed at the bottom of the panel, but before the list in the DOM: the tabs come before the
          panel they control, and the keyboard reaches them without going through every card. */}
      {tabs.length > 1 && (
        <SectionTabs
          tabs={tabs}
          selectedId={data.selected.id}
          onSelect={(id) => {
            void selectSection(id);
          }}
          idPrefix={idPrefix}
        />
      )}
      <div id={panelId(idPrefix)} ref={panel} {...panelProps}>
        <SectionContent key={data.selected.id} data={data} filterInput={filterInput} />
      </div>
    </div>
  );
}

/** The pull request list: a quick filter, one card per PR and the section bar at the bottom. */
function ListBody() {
  const data = useListData();
  const idPrefix = useId();
  const panel = useRef<HTMLDivElement>(null);
  const filterInput = useRef<HTMLElement>(null);
  useListVisibility(panel, data);
  useKeepFocus(panel);
  if (!data.selected) return <NoSections />;
  if (!data.snap) return <LoadingList />;
  return (
    <LoadedList
      data={{ ...data, snap: data.snap, selected: data.selected }}
      panel={panel}
      filterInput={filterInput}
      idPrefix={idPrefix}
    />
  );
}

export function ListView() {
  return <ListBody />;
}

import type { RefObject } from 'preact';
import { useId, useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { sectionLabel } from '../../lib/sectionLabel';
import { AlertIcon, InboxIcon } from '../components/icons';
import { lazy } from '../components/lazy';
import { NotifyOffer } from '../components/NotifyOffer';
import { panelId, SectionTabs } from '../components/SectionTabs';
import { StatusBanner } from '../components/StatusBanner';
import { ButtonLink } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { useKeepFocus } from '../components/ui/focus';
import { Skeleton } from '../components/ui/Skeleton';
import { listFolded, wide } from '../state/fullPage';
import { handedOver, listScroll, selectSection } from '../state/listContext';
import { expandedIds } from '../state/prDetail';
import { settingsHref } from '../state/router';
import { pollState } from '../state/store';
import { SectionContent } from './ListSections';
import { type LoadedListData, useListData, useListVisibility } from './ListState';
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

const KeptCard = lazy(() => import('./KeptCard').then((m) => m.KeptCard));
const SearchResults = lazy(() => import('./SearchResults').then((m) => m.SearchResults));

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
  idPrefix,
}: {
  data: LoadedListData;
  panel: RefObject<HTMLDivElement>;
  idPrefix: string;
}) {
  const searching = data.results !== undefined;
  useLayoutEffect(() => {
    if (!searching) return;
    return () => {
      document.documentElement.scrollTop = listScroll.current;
    };
  }, [searching]);
  // A search covers every section: none is selected, so the bar leaves with them.
  const tabs = data.results ? [] : sectionTabs(data);
  // A lone section has no tabs. The panel is named by the section's full name rather than by its
  // tab, which is not there when the section is under "More".
  const panelProps =
    tabs.length > 1 ? { role: 'tabpanel' as const, 'aria-label': sectionLabel(data.selected) } : {};
  return (
    <div class="list" data-folded={wide.value && listFolded.value && !searching}>
      <StatusBanner />
      {!data.results && <NotifyOffer />}
      {/* Fixed at the bottom of the panel, but before the list in the DOM: the tabs come before the
          panel they control, and the keyboard reaches them without going through every card. */}
      {tabs.length > 1 && (
        <SectionTabs
          tabs={tabs}
          selectedId={data.selected.id}
          onSelect={(id) => {
            // The full page opens the first card of the section asked for.
            if (wide.value && id !== data.selected.id) expandedIds.value = [];
            void selectSection(id);
          }}
          idPrefix={idPrefix}
        />
      )}
      {wide.value && <KeptCard data={data} />}
      <div id={panelId(idPrefix)} ref={panel} {...panelProps}>
        {data.results ? (
          <SearchResults data={data} results={data.results} />
        ) : (
          <SectionContent key={data.selected.id} data={data} />
        )}
      </div>
    </div>
  );
}

/**
 * Opens the pull request the panel or the full page left to the other. The full page always shows
 * one beside the list: the first card, until one is chosen. Never another in its place: one that the
 * list does not have, or no more, is a `KeptCard`.
 */
function useOpenCard(panel: RefObject<HTMLDivElement>) {
  useLayoutEffect(() => {
    const list = panel.current;
    if (!list) return;
    const cards = [...list.querySelectorAll<HTMLElement>('[data-pr-id]')];
    const { current: wanted } = handedOver;
    if (cards.length > 0) handedOver.current = undefined;
    const handed = wanted && cards.find(({ dataset }) => dataset.prId === wanted);
    if (wanted && (handed || (wide.value && cards.length > 0))) {
      expandedIds.value = [wanted];
      if (handed) handed.scrollIntoView({ block: 'center' });
      return;
    }
    if (!wide.value || expandedIds.value.length > 0) return;
    const first = cards[0]?.dataset.prId;
    if (first) expandedIds.value = [first];
  });
}

/** The pull request list: one card per PR and the section bar at the bottom, or search results. */
function ListBody() {
  const data = useListData();
  const idPrefix = useId();
  const panel = useRef<HTMLDivElement>(null);
  useListVisibility(panel, data);
  useKeepFocus(panel);
  useOpenCard(panel);
  if (!data.selected) return <NoSections />;
  if (!data.snap) return <LoadingList />;
  return (
    <LoadedList
      data={{ ...data, snap: data.snap, selected: data.selected }}
      panel={panel}
      idPrefix={idPrefix}
    />
  );
}

export function ListView() {
  return <ListBody />;
}

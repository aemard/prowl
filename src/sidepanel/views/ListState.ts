import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { sameLogin } from '../../lib/login';
import type { Section, Snapshot } from '../../lib/model';
import { isSeen } from '../../lib/storage/prLocal';
import { useNow } from '../components/useNow';
import { sendToBackground } from '../state/background';
import { useCardTransitions } from '../state/cardTransitions';
import { auth, pollState, prLocal, settings, snapshot } from '../state/store';
import {
  filterPullRequests,
  groupByRepo,
  type SectionParts,
  sortPullRequests,
  splitSection,
} from './ListModel';

export {
  activeSectionId,
  filterQuery,
  foldChoices,
  foldedGroups,
  foldKey,
  toggleFolded,
} from '../state/listContext';

import { activityKey } from '../../lib/activity';
import { needsYouIds } from '../../lib/needsYou';
import {
  activeSectionId,
  filterQuery,
  foldChoices,
  foldedGroups,
  foldKey,
} from '../state/listContext';

const NOTHING: SectionParts = { shown: [], inactive: [], snoozed: [] };
export const pullRequestsOf = (snap: Snapshot, section: Section) =>
  (snap.sections[section.id] ?? []).flatMap((id) => snap.pullRequests[id] ?? []);

function currentSnapshot() {
  // Never show a snapshot left by another account when sign-out raced a poll.
  const viewer = auth.value?.viewer.login;
  const raw = snapshot.value;
  return raw && (!viewer || sameLogin(raw.viewer.login, viewer)) ? raw : undefined;
}

/**
 * Per section, the PRs that pass the filter in the chosen order: cards (counted), then the
 * inactive and the snoozed ones, each set aside behind a fold at the end (`splitSection`).
 */
function sectionParts(enabled: Section[], snap: Snapshot | undefined, query: string) {
  const current = settings.value;
  const local = prLocal.value;
  const clock = Date.now();
  const rule = {
    afterDays: current.foldInactiveAfterDays,
    needsYou: snap ? needsYouIds(snap) : new Set<string>(),
  };
  return new Map(
    enabled.map((section) => [
      section.id,
      snap
        ? splitSection(
            sortPullRequests(
              filterPullRequests(pullRequestsOf(snap, section), query),
              current.sort,
            ),
            local,
            clock,
            rule,
          )
        : NOTHING,
    ]),
  );
}

export function useListData() {
  const now = useNow(30_000);
  const current = settings.value;
  const { snap, activityBySection } = useCardTransitions(
    currentSnapshot(),
    pollState.value,
    JSON.stringify([
      current.sections,
      current.repoInclude,
      current.repoExclude,
      current.unfollowedTeams,
    ]),
  );
  const local = prLocal.value;
  const query = filterQuery.value;
  const enabled = current.sections.filter((section) => section.enabled);
  const selected = enabled.find((section) => section.id === activeSectionId.value) ?? enabled[0];
  const parts = sectionParts(enabled, snap, query);
  const { shown, inactive, snoozed } = (selected && parts.get(selected.id)) || NOTHING;
  const filtering = query.trim() !== '';
  const folds = foldStates(selected?.id ?? '', shown.length === 0, filtering);
  const inactiveOpen = inactive.length > 0 && folds.inactiveOpen;
  // Grouped, only the cards of open groups are rendered: a folded group is not on screen, so its
  // cards are not marked seen. Inactive and snoozed PRs stay flat, with their repository on the
  // card; inactive ones count as on screen only while their fold is open, snoozed ones never.
  const grouped = current.groupByRepo;
  const groups = grouped ? groupByRepo(shown) : [];
  const rendered = [
    ...(grouped ? groups.filter(({ repo }) => !folds.isFolded(repo)).flatMap((g) => g.prs) : shown),
    ...(inactiveOpen ? inactive : []),
  ];
  return {
    now,
    activity: activityBySection[selected?.id ?? ''] ?? {},
    snap,
    local,
    query,
    filtering,
    enabled,
    selected,
    parts,
    shown,
    inactive,
    inactiveOpen,
    inactiveAfterDays: current.foldInactiveAfterDays,
    snoozed,
    snoozedOpen: folds.snoozedOpen,
    grouped,
    groups,
    isFolded: folds.isFolded,
    seeable: rendered,
  };
}

/** The folds at the end of a section, named beside its repositories in `foldChoices`. */
export const INACTIVE = 'inactive';
export const SNOOZED = 'snoozed';

/** As the user left this fold under the current filter text, else `otherwise`. */
function foldOpen(sectionId: string, fold: string, otherwise: boolean) {
  const choice = foldChoices.value[foldKey(sectionId, fold)];
  return choice?.query === filterQuery.value ? choice.open : otherwise;
}

/** What is open in a section. A filter opens what holds its matches: behind a fold, they read as none. */
function foldStates(sectionId: string, nothingShown: boolean, filtering: boolean) {
  return {
    inactiveOpen: foldOpen(sectionId, INACTIVE, filtering || nothingShown),
    snoozedOpen: foldOpen(sectionId, SNOOZED, filtering),
    isFolded: (repo: string) =>
      filtering
        ? !foldOpen(sectionId, repo, true)
        : foldedGroups.value.includes(foldKey(sectionId, repo)),
  };
}

/** Opens or closes a fold for this panel session, under the current filter text. */
export function setFoldOpen(sectionId: string, fold: string, open: boolean) {
  foldChoices.value = {
    ...foldChoices.value,
    [foldKey(sectionId, fold)]: { open, query: filterQuery.value },
  };
}

type ListData = ReturnType<typeof useListData>;
export type LoadedListData = ListData & { snap: Snapshot; selected: Section };

/**
 * A section's count: its cards, and under a filter every match, set aside or not, since the
 * filter opens the folds.
 */
export function matchCount(data: LoadedListData, sectionId: string) {
  const { shown, inactive, snoozed } = data.parts.get(sectionId) ?? NOTHING;
  return shown.length + (data.filtering ? inactive.length + snoozed.length : 0);
}

/** Marked once when cards first render; the E2E performance budget measures this. */
export const LIST_RENDERED_MARK = 'prowl:list-rendered';
let listRendered = false;
/** How long a card must stay on screen before it counts as seen. */
const SEEN_DELAY_MS = 1500;

function usePanelVisible() {
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');
  useLayoutEffect(() => {
    const update = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', update);
    update();
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible;
}

function bottomBarHeight() {
  const bar = document.querySelector<HTMLElement>('[data-bottom-bar]');
  return bar ? bar.offsetHeight + (Number.parseFloat(getComputedStyle(bar).bottom) || 0) : 0;
}

const VISIBILITY_STEPS = Array.from({ length: 11 }, (_, step) => step / 10);

/** On screen: 60 % of the card, or 60 % of the viewport for a card taller than it. */
function isVisible(entry: IntersectionObserverEntry) {
  const { isIntersecting, intersectionRatio, intersectionRect, rootBounds, boundingClientRect } =
    entry;
  return (
    isIntersecting &&
    (intersectionRatio >= 0.6 ||
      (rootBounds !== null &&
        rootBounds.height > 0 &&
        boundingClientRect.height > rootBounds.height &&
        intersectionRect.height >= rootBounds.height * 0.6))
  );
}

/**
 * Sends `markSeen` for the unseen cards that have been on screen for `SEEN_DELAY_MS` while the
 * panel is visible. A scroll or a new snapshot restarts the wait, so only cards the user rested
 * on are marked; a card behind the section bar is not on screen. `renderedKey` changes with the
 * rendered cards and the bar; `unseenKey` lists the ones to mark, one id per line.
 */
function useMarkSeen(
  list: { current: HTMLElement | null },
  renderedKey: string,
  unseenKey: string,
  versions: Record<string, { updatedAt: string; facts: string }>,
) {
  const [onScreen, setOnScreen] = useState<string[]>([]);
  const panelVisible = usePanelVisible();
  const versionKey = JSON.stringify(versions);
  useEffect(() => {
    const visible = new Set<string>();
    const cards = [...(list.current?.querySelectorAll('[data-pr-id]') ?? [])];
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.prId;
          if (id) visible[isVisible(entry) ? 'add' : 'delete'](id);
        }
        setOnScreen([...visible]);
      },
      {
        // Every tenth, so isVisible re-checks cards of any height, including ones expanded later.
        threshold: VISIBILITY_STEPS,
        rootMargin: `0px 0px ${-bottomBarHeight()}px 0px`,
      },
    );
    for (const card of cards) observer.observe(card);
    return () => {
      observer.disconnect();
      setOnScreen([]);
    };
  }, [renderedKey]);
  // Scrolling and folding only adjust the next poll's order; they never fetch on their own.
  const onScreenKey = onScreen.join('\n');
  // Every publication renews the hint (it expires after a minute), including a poll's partial
  // ones, which keep the previous `fetchedAt` until the poll completes.
  const published = snapshot.value;
  useEffect(() => {
    void sendToBackground({ type: 'mergePriority', prIds: panelVisible ? onScreen : [] });
    return () => {
      void sendToBackground({ type: 'mergePriority', prIds: [] });
    };
  }, [panelVisible, onScreenKey, published]);
  useEffect(() => {
    const unseen = new Set(unseenKey.split('\n'));
    const prIds = onScreen.filter((id) => unseen.has(id));
    if (!panelVisible || prIds.length === 0) return;
    const timer = setTimeout(() => {
      // A visibility event can precede the next effect cleanup. Read the live state at send time.
      if (document.visibilityState !== 'visible') return;
      void sendToBackground({
        type: 'markSeen',
        prIds,
        versions: Object.fromEntries(Object.entries(versions).filter(([id]) => prIds.includes(id))),
      });
    }, SEEN_DELAY_MS);
    return () => clearTimeout(timer);
  }, [panelVisible, onScreen, unseenKey, versionKey]);
}

export function useListVisibility(panel: { current: HTMLElement | null }, data: ListData) {
  useEffect(() => {
    if (listRendered || data.shown.length === 0) return;
    listRendered = true;
    performance.mark(LIST_RENDERED_MARK);
  });
  const versions = Object.fromEntries(
    data.seeable.map((pr) => [pr.id, { updatedAt: pr.updatedAt, facts: activityKey(pr) }]),
  );
  useMarkSeen(
    panel,
    [
      data.enabled.length > 1,
      ...data.seeable.map((pr) => `${pr.id}:${JSON.stringify(versions[pr.id])}`),
    ].join('\n'),
    data.seeable
      .filter((pr) => !isSeen(data.local, pr.id, pr.updatedAt, activityKey(pr)))
      .map((pr) => pr.id)
      .join('\n'),
    versions,
  );
}

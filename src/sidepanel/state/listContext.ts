import { batch, effect, signal } from '@preact/signals';
import type { PanelState } from '../../lib/model';
import { normalizePanelState } from '../../lib/storage/panelState';
import { withSignedIn } from '../../lib/storage/session';
import { updateItem } from '../../lib/storage/storage';
import { auth, hydrated, panelState } from './store';

export const activeSectionId = signal<string | undefined>(undefined);
export const foldedGroups = signal<string[]>([]);
/** Search text never survives closing the panel or changing account. */
export const filterQuery = signal('');
/** The search screen is open, in place of the list. */
export const searchOpen = signal(false);
/** How far the list was scrolled when the search opened, to come back there. */
export const listScroll = { current: 0 };
/** Section id -> the user opened or closed its "No activity" fold. Panel session only. */
export const inactiveFolds = signal<Record<string, boolean>>({});
/** "Not now" on the notifications offer, for this account on this device (`PanelState`). */
export const notifyOfferDismissed = signal(false);
/** The full page shows the two versions of a file side by side (`PanelState`). */
export const splitDiff = signal(false);

/** The pull request the panel, or the full page, had open when the other took over (`handOver`). */
export const handedOver: { current?: string } = {};

let account: string | undefined;
let restored = false;
effect(() => {
  const login = auth.value?.viewer.login.toLowerCase();
  if (account !== login) {
    account = login;
    restored = false;
    batch(() => {
      activeSectionId.value = undefined;
      foldedGroups.value = [];
      filterQuery.value = '';
      searchOpen.value = false;
      inactiveFolds.value = {};
      notifyOfferDismissed.value = false;
      splitDiff.value = false;
    });
  }
  // Once per account: later storage events are this panel's own writes coming back, and
  // applying them would replay older choices over newer ones.
  if (restored || !hydrated.value || !login) return;
  restored = true;
  const saved = panelState.peek();
  const matching = saved?.login === login ? saved : undefined;
  batch(() => {
    activeSectionId.value = matching?.activeSectionId;
    foldedGroups.value = matching?.foldedGroups ?? [];
    notifyOfferDismissed.value = matching?.notifyOfferDismissed === true;
    splitDiff.value = matching?.splitDiff === true;
  });
  handedOver.current = matching?.openPr;
  // Once: the next panel opened starts from its list.
  if (matching?.openPr) void handOver(undefined);
});

async function updateContext(change: (current: PanelState) => PanelState): Promise<void> {
  const session = auth.value;
  if (!session) return;
  const login = session.viewer.login.toLowerCase();
  await withSignedIn(session, () =>
    updateItem('panelState', (raw) => {
      const saved = normalizePanelState(raw);
      return change(saved?.login === login ? saved : { login, foldedGroups: [] });
    }),
  );
}

export async function selectSection(id: string): Promise<void> {
  activeSectionId.value = id;
  await updateContext((current) => ({ ...current, activeSectionId: id }));
}

/** Leaves `prId` to open to the next panel or full page that starts. */
export const handOver = (prId: string | undefined): Promise<void> =>
  updateContext(({ openPr: _, ...current }) => ({ ...current, ...(prId && { openPr: prId }) }));

export const foldKey = (sectionId: string, repo: string) => `${sectionId}\n${repo}`;

/** Stores the new state of the key, not a flip: another panel window may have flipped it first. */
export async function toggleFolded(key: string): Promise<void> {
  const fold = !foldedGroups.value.includes(key);
  const apply = (folded: string[]) => {
    const rest = folded.filter((value) => value !== key);
    return fold ? [...rest, key] : rest;
  };
  foldedGroups.value = apply(foldedGroups.value);
  await updateContext((current) => ({ ...current, foldedGroups: apply(current.foldedGroups) }));
}

/** Hides the notifications offer for good on this device, for this account. */
export async function dismissNotifyOffer(): Promise<void> {
  notifyOfferDismissed.value = true;
  await updateContext((current) => ({ ...current, notifyOfferDismissed: true }));
}

export async function setSplitDiff(on: boolean): Promise<void> {
  splitDiff.value = on;
  await updateContext(({ splitDiff: _, ...current }) => ({
    ...current,
    ...(on && { splitDiff: true as const }),
  }));
}

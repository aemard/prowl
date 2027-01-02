/**
 * Side panel state: one signal per storage key, filled from `chrome.storage.local` before the
 * first real render and kept in sync by `onChanged` (so writes from the service worker, such
 * as a new snapshot, show up without any message). The panel only reads these; the service
 * worker owns `snapshot` and `pollState`.
 */
import { batch, computed, effect, signal, untracked } from '@preact/signals';
import {
  type AuthState,
  type PanelState,
  type PollState,
  type PrLocalState,
  type Settings,
  type Snapshot,
  STORAGE_KEYS,
  type StorageKey,
  type SyncState,
  type TeamsState,
} from '../../lib/model';
import { normalizePanelState } from '../../lib/storage/panelState';
import { emptyPrLocal, normalizePrLocal } from '../../lib/storage/prLocal';
import { defaultSettings, normalizeSettings } from '../../lib/storage/settings';
import { getItems, subscribe } from '../../lib/storage/storage';

export const settings = signal<Settings>(defaultSettings());
/** Undefined = signed out. */
export const auth = signal<AuthState | undefined>(undefined);
export const snapshot = signal<Snapshot | undefined>(undefined);
export const pollState = signal<PollState | undefined>(undefined);

// One value per sign-in, by the rule loaders check (`sameSignIn`): a rewrite of `auth` for the
// same sign-in keeps it, signing in again changes it, even with the same token.
const signIn = computed(() => {
  const current = auth.value;
  return current && `${current.createdAt}:${current.viewer.login.toLowerCase()}`;
});

/**
 * Runs `reset` now and at every new sign-in (or sign-out): what the panel read for one sign-in
 * (details, conversations, AI answers) must not show in the next. Loaders also check, as they
 * publish, that `auth.value` is still the sign-in they started in (`sameSignIn`), so a read the
 * reset dropped is asked again.
 */
export function onAccountChange(reset: () => void): void {
  effect(() => {
    void signIn.value;
    untracked(reset);
  });
}
const login = computed(() => auth.value?.viewer.login.toLowerCase());
/** Runs `reset` now and when someone else signs in: what a person wrote outlives a new token. */
export function onLoginChange(reset: () => void): void {
  effect(() => {
    void login.value;
    untracked(reset);
  });
}
/** The global loader covers searching only; merge batches carry their own card indicators. */
export const listRefreshing = computed(
  () => pollState.value?.inFlight === true && pollState.value.mergePending === undefined,
);
export const prLocal = signal<PrLocalState>(emptyPrLocal());
/** The viewer's teams as the worker last discovered them; undefined until then. */
export const teams = signal<TeamsState | undefined>(undefined);
/** Whether this device syncs its settings through Chrome, and the last sync error. */
export const sync = signal<SyncState | undefined>(undefined);
export const panelState = signal<PanelState | undefined>(undefined);
/** False until the first read of storage has been applied: show a skeleton, not a guess. */
export const hydrated = signal(false);

/** What the panel shows; the quiet-hours digest and the snapshot's stamp are the worker's alone. */
type PanelKey = Exclude<StorageKey, 'quietHeld' | 'snapshotStamp'>;

// Settings and prLocal are normalized on every read; auth, snapshot, pollState and teams are
// only written by Prowl, so their stored shape is trusted.
const BINDINGS: Record<PanelKey, (raw: unknown) => void> = {
  [STORAGE_KEYS.settings]: (raw) => {
    settings.value = normalizeSettings(raw);
  },
  [STORAGE_KEYS.auth]: (raw) => {
    auth.value = raw as AuthState | undefined;
  },
  [STORAGE_KEYS.snapshot]: (raw) => {
    snapshot.value = raw as Snapshot | undefined;
  },
  [STORAGE_KEYS.pollState]: (raw) => {
    pollState.value = raw as PollState | undefined;
  },
  [STORAGE_KEYS.prLocal]: (raw) => {
    prLocal.value = normalizePrLocal(raw);
  },
  [STORAGE_KEYS.teams]: (raw) => {
    teams.value = raw as TeamsState | undefined;
  },
  [STORAGE_KEYS.sync]: (raw) => {
    sync.value = raw as SyncState | undefined;
  },
  [STORAGE_KEYS.panelState]: (raw) => {
    panelState.value = normalizePanelState(raw);
  },
};
const KEYS = Object.keys(BINDINGS) as PanelKey[];

/**
 * Reads every key into the signals, then keeps them in sync. Returns the function that stops
 * listening. A change that arrives while the first read is in flight wins over that (older)
 * read, so a stale `pollState.inFlight` cannot stick.
 */
export async function hydrateStore(): Promise<() => void> {
  hydrated.value = false;
  const changed = new Set<PanelKey>();
  const stops = KEYS.map((key) =>
    subscribe(key, (value) => {
      changed.add(key);
      BINDINGS[key](value);
    }),
  );
  const stored: Partial<Record<PanelKey, unknown>> = await getItems(KEYS);
  batch(() => {
    for (const key of KEYS) if (!changed.has(key)) BINDINGS[key](stored[key]);
    hydrated.value = true;
  });
  return () => {
    for (const stop of stops) stop();
  };
}

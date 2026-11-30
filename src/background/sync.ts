/**
 * Optional settings sync (US-041). While this device's `sync.enabled` is on, settings are mirrored
 * to `chrome.storage.sync` (Chrome's own sync, one key), and settings another device synced come
 * back through `mergeSyncedSettings`: normalized like any untrusted stored value, and a copy an
 * older Prowl wrote keeps this device's values for the fields it does not know. Chrome sync resolves
 * concurrent writes by keeping the last one. Only settings go there: the token, the snapshot,
 * local PR state and teams never leave the device. A write happens only when the two copies
 * differ, which also stops each side from echoing the other.
 */
import { setLanguage, t } from '../lib/i18n';
import { type Settings, STORAGE_KEYS } from '../lib/model';
import { jsonEqual } from '../lib/storage/guards';
import { loadSettings, normalizeSettings, subscribeSettings } from '../lib/storage/settings';
import { getItem, subscribe, updateItem } from '../lib/storage/storage';
import { mergeSyncedSettings } from '../lib/storage/syncedSettings';

/** The only key Prowl writes to `chrome.storage.sync`. */
export const SYNCED_KEY = 'settings';
/**
 * Hiding settings Prowl dropped, kept off in the synced copy only: an older Prowl on another
 * device reads them, and takes a missing stale key for "hide after 20 days".
 */
const LEGACY_HIDING_OFF = { hideStaleAfterDays: 0, hideDrafts: false, hideBots: false };
/** `chrome.storage.sync.QUOTA_BYTES_PER_ITEM`, which counts the key and the JSON value. */
const MAX_ITEM_BYTES = 8192;

const enabled = async () => (await getItem(STORAGE_KEYS.sync))?.enabled === true;
const remoteSettings = async (): Promise<unknown> =>
  (await chrome.storage.sync.get(SYNCED_KEY))[SYNCED_KEY];

const recordError = (error: string | null) =>
  updateItem(STORAGE_KEYS.sync, (state) => ({ enabled: state?.enabled ?? false, error }));

/** Writes this device's settings to Chrome sync, unless they are already there. */
export async function pushSettings(settings: Settings): Promise<void> {
  const normalized = normalizeSettings(settings);
  await setLanguage(normalized.language);
  const synced = { ...normalized, ...LEGACY_HIDING_OFF };
  if (jsonEqual(await remoteSettings(), synced)) return recordError(null).then(() => undefined);
  const bytes = new TextEncoder().encode(SYNCED_KEY + JSON.stringify(synced)).length;
  let error: string | null = null;
  if (bytes > MAX_ITEM_BYTES) {
    error = t('yourSettingsTakeKbMoreThanThe8Kb', Math.ceil(bytes / 1024));
  } else {
    try {
      await chrome.storage.sync.set({ [SYNCED_KEY]: synced });
    } catch {
      error = t('chromeSyncDidNotTakeYourSettingsTheyStay');
    }
  }
  await recordError(error);
}

/** Applies settings another device synced (`mergeSyncedSettings`). */
export async function pullSettings(remote: unknown): Promise<void> {
  if (remote === undefined) return;
  await updateItem(STORAGE_KEYS.settings, (local) => {
    const settings = mergeSyncedSettings(remote, normalizeSettings(local));
    return local !== undefined && jsonEqual(local, settings) ? local : settings;
  });
}

/** Turning sync on adopts the copy already shared by other devices, else shares this one. */
async function start(): Promise<void> {
  const remote = await remoteSettings();
  if (remote === undefined) await pushSettings(await loadSettings());
  else await pullSettings(remote);
}

/** Registers the listeners; called synchronously at worker startup. Never rejects. */
export function watchSettingsSync(): void {
  const run = (task: () => Promise<void>) =>
    void task().catch((error) => console.error('Prowl: settings sync failed', error));
  subscribeSettings((settings) =>
    run(async () => {
      if (await enabled()) await pushSettings(settings);
    }),
  );
  chrome.storage.sync.onChanged.addListener((changes) => {
    const change = changes[SYNCED_KEY];
    if (!change) return;
    run(async () => {
      if (await enabled()) await pullSettings(change.newValue);
    });
  });
  subscribe(STORAGE_KEYS.sync, (now, before) => {
    if (now?.enabled && !before?.enabled) run(start);
  });
}

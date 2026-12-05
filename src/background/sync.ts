/**
 * Optional settings sync (US-041). While this device's `sync.enabled` is on, settings are mirrored
 * to `chrome.storage.sync` (Chrome's own sync, one key), and settings another device synced come
 * back through `mergeSyncedSettings`: normalized like any untrusted stored value, and a copy an
 * older Prowl wrote keeps this device's values for the fields it does not know. Chrome sync resolves
 * concurrent writes by keeping the last one. Only settings go there: the token, the snapshot,
 * local PR state and teams never leave the device.
 *
 * No echo can loop: every step runs one at a time (`serial`) on what is stored now, never on the
 * value an event carried; a copy is stamped with its `writer`, and a device never pulls its own
 * (its local echo, or a stale one); and a push writes only when the shared copy differs, so a pull
 * that changes nothing pushes nothing.
 */
import { setLanguage, t } from '../lib/i18n';
import { STORAGE_KEYS } from '../lib/model';
import { isRecord, jsonEqual } from '../lib/storage/guards';
import { loadSettings, normalizeSettings, subscribeSettings } from '../lib/storage/settings';
import { getItem, subscribe, updateItem, withLock } from '../lib/storage/storage';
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

const serial = (task: () => Promise<void>) => withLock('prowl:sync', task);
const enabled = async () => (await getItem(STORAGE_KEYS.sync))?.enabled === true;
const remoteSettings = async (): Promise<unknown> =>
  (await chrome.storage.sync.get(SYNCED_KEY))[SYNCED_KEY];

const recordError = (error: string | null) =>
  updateItem(STORAGE_KEYS.sync, (state) => ({ ...state, enabled: state?.enabled ?? false, error }));

/** This device's `deviceId`, made on first use. */
async function deviceId(): Promise<string> {
  const id = crypto.randomUUID();
  const state = await updateItem(STORAGE_KEYS.sync, (current) =>
    current?.deviceId ? current : { enabled: false, error: null, ...current, deviceId: id },
  );
  return state.deviceId ?? id;
}

/** Whether `remote` is a copy this device wrote. */
async function ownCopy(remote: unknown): Promise<boolean> {
  const mine = (await getItem(STORAGE_KEYS.sync))?.deviceId;
  return isRecord(remote) && mine !== undefined && remote.writer === mine;
}

/** Writes this device's stored settings to Chrome sync, unless the same ones are already there. */
export async function pushSettings(): Promise<void> {
  const settings = await loadSettings();
  await setLanguage(settings.language);
  const synced = { ...settings, ...LEGACY_HIDING_OFF, writer: await deviceId() };
  const remote = await remoteSettings();
  if (isRecord(remote) && jsonEqual({ ...remote, writer: synced.writer }, synced)) {
    return recordError(null).then(() => undefined);
  }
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

/** Applies the shared copy as it is now, unless this device wrote it. */
async function pullShared(): Promise<void> {
  const remote = await remoteSettings();
  if (!(await ownCopy(remote))) await pullSettings(remote);
}

/**
 * Turning sync on adopts the copy other devices share (remote wins: the device joining takes
 * the profile's settings). With none, or only this device's own earlier copy, this one is shared.
 */
async function start(): Promise<void> {
  const remote = await remoteSettings();
  if (remote === undefined || (await ownCopy(remote))) await pushSettings();
  else await pullSettings(remote);
}

/** Registers the listeners; called synchronously at worker startup. Never rejects. */
export function watchSettingsSync(): void {
  const whileEnabled = (task: () => Promise<void>) =>
    void serial(async () => {
      if (await enabled()) await task();
    }).catch((error) => console.error('Prowl: settings sync failed', error));
  subscribeSettings(() => whileEnabled(pushSettings));
  chrome.storage.sync.onChanged.addListener((changes) => {
    if (changes[SYNCED_KEY]) whileEnabled(pullShared);
  });
  subscribe(STORAGE_KEYS.sync, (now, before) => {
    if (now?.enabled && !before?.enabled) whileEnabled(start);
  });
}

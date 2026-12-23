import { expect, it, vi } from 'vitest';
import { type Settings, STORAGE_KEYS } from '../lib/model';
import {
  loadSettings,
  normalizeSettings,
  SETTINGS_VERSION,
  updateSettings,
} from '../lib/storage/settings';
import { setItem } from '../lib/storage/storage';
import { SYNCED_KEY, watchSettingsSync } from './sync';

const LEGACY_EVENTS = [
  'ci_failed',
  'ci_passed',
  'review_new',
  'approved',
  'changes_requested',
  'comment_new',
  'ready_to_merge',
  'merged',
  'closed',
] as const;

/**
 * Prowl 1.5.0's `normalizeSettings` (`git show main:src/lib/storage/settings.ts`), for the fields
 * where it differs: version 2, no turn badge (its default is "attention"), no your-turn section,
 * its own event list, no local AI, single-key shortcuts, inactive fold or density, the hiding settings
 * kept off.
 */
function normalizeAs150(value: unknown) {
  const {
    localAi: _ai,
    singleKeyShortcuts: _keys,
    foldInactiveAfterDays: _fold,
    density: _density,
    ...shared
  } = normalizeSettings(value);
  const { events } = shared.notifications;
  return {
    ...shared,
    version: 2,
    badge: shared.badge === 'turn' ? 'attention' : shared.badge,
    sections: shared.sections.filter((section) => section.kind !== 'your_turn'),
    notifications: {
      ...shared.notifications,
      events: Object.fromEntries(LEGACY_EVENTS.map((type) => [type, events[type]])),
    },
    hideStaleAfterDays: 0,
    hideDrafts: false,
    hideBots: false,
  };
}

const remote = async () => (await chrome.storage.sync.get(SYNCED_KEY))[SYNCED_KEY];

it('keeps the settings a 1.5.0 device cannot carry through its round trip', async () => {
  const mine = await updateSettings((settings) => ({
    ...settings,
    badge: 'turn',
    localAi: true,
    singleKeyShortcuts: false,
    foldInactiveAfterDays: 90,
    density: 'compact',
    sections: settings.sections.map((section) =>
      section.kind === 'your_turn' ? { ...section, enabled: false } : section,
    ),
    notifications: {
      ...settings.notifications,
      events: { ...settings.notifications.events, review_requested: false, your_turn: false },
    },
  }));
  watchSettingsSync();
  await setItem(STORAGE_KEYS.sync, { enabled: true, error: null });
  await vi.waitFor(async () => expect(await remote()).toMatchObject({ localAi: true }));

  // The 1.5.0 device pulls the copy and pushes back its own normalized one, first unchanged
  // (its echo), then with a change made there.
  const echoed = normalizeAs150(await remote());
  await chrome.storage.sync.set({ [SYNCED_KEY]: echoed });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(await loadSettings()).toEqual(mine);

  await chrome.storage.sync.set({ [SYNCED_KEY]: { ...echoed, sort: 'repo' } });
  const expected: Settings = { ...mine, sort: 'repo' };
  await vi.waitFor(async () => expect(await loadSettings()).toEqual(expected));
  // This device shares the merged copy again, so the next device that knows more gets it all.
  await vi.waitFor(async () =>
    expect(await remote()).toMatchObject({ ...expected, version: SETTINGS_VERSION }),
  );
});

import { describe, expect, it } from 'vitest';
import type { Settings } from '../model';
import { defaultSettings, SETTINGS_VERSION } from './settings';
import { mergeSyncedSettings } from './syncedSettings';

/** This device: every field version 3 added moved away from its default. */
const local = (): Settings => {
  const settings = defaultSettings();
  return {
    ...settings,
    notifications: {
      ...settings.notifications,
      events: { ...settings.notifications.events, review_requested: false },
    },
    localAi: true,
    singleKeyShortcuts: false,
    foldInactiveAfterDays: 60,
    density: 'compact',
  };
};

/** A version 2 copy: what a version 2 device keeps of `settings`, with changes of its own. */
const v2Copy = (settings: Settings) => {
  const {
    localAi: _ai,
    singleKeyShortcuts: _keys,
    foldInactiveAfterDays: _fold,
    density: _density,
    ...rest
  } = settings;
  const { review_requested: _review, ...events } = settings.notifications.events;
  return {
    ...rest,
    version: 2,
    sort: 'repo',
    notifications: { ...settings.notifications, events: { ...events, ci_failed: false } },
  };
};

describe('mergeSyncedSettings', () => {
  it('adopts a copy from this version or a later one whole', () => {
    const remote = { ...defaultSettings(), theme: 'dark' };
    expect(mergeSyncedSettings(remote, local())).toEqual(remote);
    const future = { ...remote, version: SETTINGS_VERSION + 1, future: true };
    expect(mergeSyncedSettings(future, local())).toEqual(remote);
  });

  it('keeps what version 3 added when a version 2 device wrote the copy', () => {
    const mine: Settings = local();
    // Its own changes arrive, and what it cannot carry stays as this device had it.
    expect(mergeSyncedSettings(v2Copy(mine), mine)).toEqual({
      ...mine,
      sort: 'repo',
      notifications: {
        ...mine.notifications,
        events: { ...mine.notifications.events, ci_failed: false },
      },
    });
  });

  it('treats an unversioned copy as version 1 and junk as defaults', () => {
    expect(mergeSyncedSettings({ theme: 'dark' }, local())).toMatchObject({
      theme: 'dark',
      localAi: true,
    });
    expect(mergeSyncedSettings('junk', local())).toEqual(defaultSettings());
  });
});

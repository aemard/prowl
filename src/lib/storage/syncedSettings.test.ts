import { describe, expect, it } from 'vitest';
import type { Settings } from '../model';
import { defaultSettings, SETTINGS_VERSION } from './settings';
import { presets } from './settings.test-support';
import { mergeSyncedSettings } from './syncedSettings';

/** This device: every field versions 3 and 4 added moved away from its default. */
const local = (): Settings => {
  const settings = defaultSettings();
  const all = presets({ your_turn: false });
  return {
    ...settings,
    // Your turn moved first, and off.
    sections: [...all.slice(-1), ...all.slice(0, -1)],
    notifications: {
      ...settings.notifications,
      events: { ...settings.notifications.events, review_requested: false, your_turn: false },
    },
    localAi: true,
    singleKeyShortcuts: false,
    foldInactiveAfterDays: 60,
    density: 'compact',
  };
};

/** A version 3 copy: what a version 3 device keeps of `settings`, with a change of its own. */
const v3Copy = (settings: Settings) => {
  const { foldInactiveAfterDays: _fold, density: _density, ...rest } = settings;
  return { ...rest, version: 3, theme: 'dark' };
};

/** A version 2 copy: what a version 2 device keeps of `settings`, with changes of its own. */
const v2Copy = (settings: Settings) => {
  const { localAi: _ai, singleKeyShortcuts: _keys, ...rest } = v3Copy(settings);
  const { review_requested: _review, your_turn: _turn, ...events } = settings.notifications.events;
  return {
    ...rest,
    version: 2,
    theme: settings.theme,
    sort: 'repo',
    badge: settings.badge === 'turn' ? 'attention' : settings.badge,
    sections: settings.sections.filter((section) => section.kind !== 'your_turn'),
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
    const mine: Settings = { ...local(), badge: 'turn' };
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

  it('keeps the inactive fold and the density when a version 3 device wrote the copy', () => {
    const mine = local();
    expect(mergeSyncedSettings(v3Copy(mine), mine)).toEqual({ ...mine, theme: 'dark' });
    expect(mergeSyncedSettings(v3Copy(defaultSettings()), mine)).toMatchObject({
      foldInactiveAfterDays: 60,
      density: 'compact',
    });
  });

  it('takes a badge a version 2 device chose, unless it is the fallback it reads turn as', () => {
    const mine: Settings = { ...local(), badge: 'turn' };
    expect(mergeSyncedSettings({ ...v2Copy(mine), badge: 'off' }, mine).badge).toBe('off');
    const unseen: Settings = { ...local(), badge: 'unseen' };
    expect(mergeSyncedSettings({ ...v2Copy(unseen), badge: 'attention' }, unseen).badge).toBe(
      'attention',
    );
  });

  it('puts the kept section back at its place in a shorter list', () => {
    const mine = local();
    mine.sections.push(...mine.sections.splice(0, 1));
    const remote = { ...v2Copy(mine), sections: presets().slice(0, 2) };
    expect(mergeSyncedSettings(remote, mine).sections.map((section) => section.id)).toEqual([
      'authored',
      'review_requested',
      'team_review_requested',
      'mentioned',
      'assigned',
      'your_turn',
    ]);
  });

  it('treats an unversioned copy as version 1 and junk as defaults', () => {
    expect(mergeSyncedSettings({ theme: 'dark' }, local())).toMatchObject({
      theme: 'dark',
      localAi: true,
    });
    expect(mergeSyncedSettings('junk', local())).toEqual(defaultSettings());
  });
});

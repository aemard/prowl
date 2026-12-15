import { describe, expect, it, vi } from 'vitest';
import { type Settings, STORAGE_KEYS } from '../lib/model';
import { defaultSettings, loadSettings, updateSettings } from '../lib/storage/settings';
import { setItem, updateItem } from '../lib/storage/storage';
import { type FakeDevice, type FakeDevices, installFakeDevices } from '../test/chromeDevices';
import { SYNCED_KEY, watchSettingsSync } from './sync';

/** Lets every device's listeners finish, delivers what they wrote, and again until quiet. */
async function settle(net: FakeDevices): Promise<void> {
  for (let round = 0, before = -1; round < 20 && before !== net.writes(); round += 1) {
    before = net.writes();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await net.deliver();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

const settingsOf = (device: FakeDevice) => device.run(loadSettings);
/** What the panel's switch does. */
const setSync = (device: FakeDevice, enabled: boolean) =>
  device.run(() => updateItem(STORAGE_KEYS.sync, (state) => ({ ...state, enabled, error: null })));
const turnOn = (device: FakeDevice) => setSync(device, true);

/** Two devices running the worker, B sharing `shared` with sync on. */
async function twoDevices(shared: Partial<Settings> = {}) {
  const net = installFakeDevices(2);
  const [a, b] = net.devices as [FakeDevice, FakeDevice];
  a.run(watchSettingsSync);
  b.run(watchSettingsSync);
  await b.run(() => updateSettings(shared));
  await turnOn(b);
  await settle(net);
  return { net, a, b, writesBefore: net.writes() };
}

describe('settings sync across devices', () => {
  it('settles when a change lands while sync is being turned on', async () => {
    const { net, a, b, writesBefore } = await twoDevices({ sort: 'created' });
    // Both at once on A: sync goes on (adopting B's copy) while an edit is saved.
    await a.run(async () => {
      void setItem(STORAGE_KEYS.sync, { enabled: true, error: null });
      void updateSettings({ theme: 'dark' });
    });
    await b.run(() => updateSettings({ pollIntervalMinutes: 7 }));
    await settle(net);

    expect(net.writes() - writesBefore).toBeLessThanOrEqual(4);
    const settings = await settingsOf(a);
    expect(await settingsOf(b)).toEqual(settings);
    expect(settings).toMatchObject({ sort: 'created', pollIntervalMinutes: 7 });
  });

  it('converges on the last write when two devices change settings at once', async () => {
    const { net, a, b, writesBefore } = await twoDevices();
    await turnOn(a);
    await settle(net);
    await a.run(() => updateSettings({ theme: 'dark' }));
    await b.run(() => updateSettings({ theme: 'light' }));
    await settle(net);

    expect(net.writes() - writesBefore).toBeLessThanOrEqual(3);
    expect((await settingsOf(a)).theme).toBe('light');
    expect((await settingsOf(b)).theme).toBe('light');
  });

  it('never pulls its own copy back over a later change, even a stale echo', async () => {
    const { net, a } = await twoDevices();
    await turnOn(a);
    await settle(net);
    await a.run(() => updateSettings({ theme: 'dark' }));
    // The echo of that write arrives after the next change was saved.
    await a.run(() => updateSettings({ theme: 'light' }));
    await settle(net);
    expect((await settingsOf(a)).theme).toBe('light');
  });

  it('shares its own settings when turned on again over the copy it wrote itself', async () => {
    const { net, a } = await twoDevices();
    await turnOn(a);
    await settle(net);
    await a.run(() => updateSettings({ theme: 'dark' }));
    await settle(net);
    await setSync(a, false);
    await a.run(() => updateSettings({ sort: 'repo' }));
    // The worker restarts in between: only what is stored tells it which copy is its own.
    for (const event of [a.chrome.storage.local.onChanged, a.chrome.storage.sync.onChanged]) {
      event.clear();
    }
    a.run(watchSettingsSync);
    await turnOn(a);
    await settle(net);
    expect((await settingsOf(a)).sort).toBe('repo');
  });

  it('adopts a copy without a writer (an older Prowl) like any other device’s', async () => {
    const { net, a, b } = await twoDevices();
    await turnOn(a);
    await settle(net);
    await b.run(() =>
      chrome.storage.sync.set({ [SYNCED_KEY]: { ...defaultSettings(), sort: 'created' } }),
    );
    await settle(net);
    await vi.waitFor(async () => expect((await settingsOf(a)).sort).toBe('created'));
  });
});

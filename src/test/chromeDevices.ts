/**
 * Several devices signed in to one Chrome profile, for code that runs against `chrome.storage.sync`
 * on each of them. Every device is its own `createFakeChrome()` (its own local storage and
 * listeners); `globalThis.chrome` resolves to the device whose code is running (an
 * `AsyncLocalStorage` context that follows awaits and the listeners a device's events call).
 *
 * Like Chrome sync, a device's write lands on its own copy of the sync area at once (and its
 * `onChanged` fires there), and reaches the others only when the test calls `deliver()`: the server
 * takes the pending writes in order, the last one wins, and every device whose copy differs from
 * the server's is updated to it (its `onChanged` fires then). The test decides when the network
 * runs, so a race plays out the same way every time.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';
import { createFakeChrome, type FakeChrome } from './chrome';

export interface FakeDevice {
  readonly chrome: FakeChrome;
  /** Runs `task` as this device: every `chrome` it reaches, directly or in callbacks, is this one. */
  run<T>(task: () => T): T;
}

export interface FakeDevices {
  readonly devices: FakeDevice[];
  /** Writes the devices made to `chrome.storage.sync` so far. */
  readonly writes: () => number;
  /** Sends the pending writes to the server, then the server's copy to every device. */
  deliver(): Promise<void>;
}

type SyncItems = Record<string, unknown>;

/** Past this many writes, `set` rejects: an echo loop fails its test instead of hanging it. */
const MAX_WRITES = 100;

/** Replaces `globalThis.chrome` with `count` devices until the next `installFakeChrome()`. */
export function installFakeDevices(count: number): FakeDevices {
  const current = new AsyncLocalStorage<FakeChrome>();
  const server = new Map<string, unknown>();
  const outbox: SyncItems[] = [];
  let writes = 0;
  const chromes = Array.from({ length: count }, () => {
    const chrome = createFakeChrome();
    const area = chrome.storage.sync;
    const write = area.set.bind(area);
    area.set = async (items: SyncItems) => {
      writes += 1;
      if (writes > MAX_WRITES) throw new Error(`More than ${MAX_WRITES} writes to Chrome sync`);
      await write(items);
      outbox.push(structuredClone(items));
    };
    return { chrome, write };
  });
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    get: () => current.getStore() ?? chromes[0]?.chrome,
    // `installFakeChrome()` assigns a plain fake again before the next test.
    set: (value: unknown) =>
      Object.defineProperty(globalThis, 'chrome', { configurable: true, writable: true, value }),
  });
  const devices = chromes.map(({ chrome }) => ({
    chrome,
    run: <T>(task: () => T) => current.run(chrome, task),
  }));

  async function deliver(): Promise<void> {
    for (const items of outbox.splice(0)) {
      for (const [key, value] of Object.entries(items)) server.set(key, value);
    }
    for (const [index, { chrome, write }] of chromes.entries()) {
      const stale = Object.fromEntries(
        [...server].filter(
          ([key, value]) => !isDeepStrictEqual(chrome.storage.sync.data.get(key), value),
        ),
      );
      if (Object.keys(stale).length > 0) await devices[index]?.run(() => write(stale));
    }
  }

  return { devices, writes: () => writes, deliver };
}

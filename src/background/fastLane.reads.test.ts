/** Focus changes and the minute alarm judge freshness from the list's stamp, not the list. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setItem } from '../lib/storage/storage';
import { buildAuth, buildSnapshotOf } from '../test/panel';
import { checkFastLane, onChromeFocused } from './fastLane';
import { poll } from './poller';

vi.mock('./poller', async (original) => ({
  ...(await original<typeof import('./poller')>()),
  poll: vi.fn(async () => null),
}));

const MINUTE = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

/** The keys of every `chrome.storage.local` read from now on. */
function reads() {
  const get = vi.spyOn(chrome.storage.local, 'get');
  return () => get.mock.calls.flatMap(([keys]) => (Array.isArray(keys) ? keys : [keys]));
}

beforeEach(async () => {
  vi.mocked(poll).mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 304 })),
  );
  await setItem('auth', buildAuth());
});

describe('the fast lane and focus read the list only when they need it', () => {
  it('judges a fresh list from its stamp alone', async () => {
    await setItem('snapshot', buildSnapshotOf({}, { fetchedAt: ago(30_000) }));
    const keys = reads();
    await onChromeFocused(1);
    await checkFastLane();
    expect(poll).not.toHaveBeenCalled();
    expect(keys()).not.toContain('snapshot');
  });

  it('reads the list once the inbox is due, for its repositories and CI', async () => {
    await setItem('snapshot', buildSnapshotOf({}, { fetchedAt: ago(2 * MINUTE) }));
    const keys = reads();
    await checkFastLane();
    expect(keys()).toContain('snapshot');
  });

  it('reads a list stored before Prowl stamped it, and another account’s is not fresh', async () => {
    const fresh = buildSnapshotOf({}, { fetchedAt: ago(MINUTE) });
    await chrome.storage.local.set({ snapshot: fresh });
    await onChromeFocused(1);
    expect(poll).not.toHaveBeenCalled();
    await setItem('snapshot', { ...fresh, viewer: { ...fresh.viewer, login: 'someone-else' } });
    await onChromeFocused(1);
    expect(poll).toHaveBeenCalledWith({ reason: 'focus' });
  });
});

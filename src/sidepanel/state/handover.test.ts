import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getItem, setItems } from '../../lib/storage/storage';
import { fakeChrome } from '../../test/chrome';
import { buildAuth } from '../../test/panel';
import { toasts } from '../components/ui/Toast';
import { backToPanel, openFullPage } from './handover';
import { handedOver } from './listContext';
import { expandedIds } from './prDetail';
import { reviewDrafts } from './reviewDrafts';
import { auth, hydrated, hydrateStore, panelState } from './store';

let stop: (() => void) | undefined;
const close = vi.fn();

beforeEach(async () => {
  vi.stubGlobal('close', close.mockReset());
  await setItems({ auth: buildAuth() });
  stop = await hydrateStore();
});

afterEach(() => {
  vi.unstubAllGlobals();
  stop?.();
  hydrated.value = false;
  auth.value = undefined;
  panelState.value = undefined;
  expandedIds.value = [];
  handedOver.current = undefined;
  reviewDrafts.value = {};
  toasts.value = [];
});

const left = async () => (await getItem('panelState'))?.openPr;

it("opens the full page on the card last opened, or the one asked for, in the panel's place", async () => {
  expandedIds.value = ['PR_a', 'PR_b'];
  await openFullPage();
  expect(await left()).toBe('PR_b');
  await openFullPage('PR_a');
  expect(await left()).toBe('PR_a');
  expect(fakeChrome().__state.createdTabs).toHaveLength(2);
  expect(close).toHaveBeenCalledTimes(2);
});

it('goes back to the side panel of the same window, on the pull request shown', async () => {
  const open = vi.spyOn(fakeChrome().sidePanel, 'open');
  expandedIds.value = ['PR_a'];
  await backToPanel();
  expect(await left()).toBe('PR_a');
  expect(open).toHaveBeenCalledWith({ windowId: 1 });
  expect(close).toHaveBeenCalledOnce();
});

it('stays open, and says why, while it holds text not sent', async () => {
  reviewDrafts.value = { PR_a: { 'reply:1': 'Half a reply' } };
  await openFullPage('PR_a');
  await backToPanel();
  expect(close).not.toHaveBeenCalled();
  expect(toasts.value.at(-1)?.message).toBe('This view stays open: it has text you have not sent.');
});

it('gives the pull request to the next page that starts, once', async () => {
  await openFullPage('PR_a');
  stop?.();
  hydrated.value = false;
  auth.value = undefined;
  stop = await hydrateStore();
  expect(handedOver.current).toBe('PR_a');
  await vi.waitFor(async () => expect(await left()).toBeUndefined());
});

import { act, fireEvent, render, screen, waitFor } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../lib/storage/settings';
import { getItem, setItems } from '../../lib/storage/storage';
import { buildAuth } from '../../test/panel';
import { auth, hydrated, hydrateStore, panelState, settings } from '../state/store';
import { NotifyOffer } from './NotifyOffer';
import { toasts } from './ui/Toast';

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  hydrated.value = false;
  auth.value = undefined;
  panelState.value = undefined;
  toasts.value = [];
});

const offer = () =>
  screen.queryByRole('region', { name: 'Notify me when a pull request needs me?' });

async function setup(stored: Record<string, unknown> = {}) {
  await setItems({ auth: buildAuth(), ...stored });
  stop = await hydrateStore();
  render(
    <main tabIndex={-1}>
      <NotifyOffer />
    </main>,
  );
}

describe('NotifyOffer', () => {
  it('turns notifications on with the default events, says so and gives focus back', async () => {
    const allOn = Object.fromEntries(
      Object.keys(DEFAULT_SETTINGS.notifications.events).map((type) => [type, true]),
    );
    await setup({
      settings: {
        ...DEFAULT_SETTINGS,
        notifications: { ...DEFAULT_SETTINGS.notifications, events: allOn },
      },
    });
    const enable = screen.getByRole('button', { name: 'Enable' });
    enable.focus();
    await act(async () => {
      fireEvent.click(enable);
    });
    await waitFor(() => expect(offer()).toBeNull());
    expect(settings.value.notifications).toMatchObject({
      enabled: true,
      events: DEFAULT_SETTINGS.notifications.events,
    });
    await waitFor(() =>
      expect(toasts.value.map((toast) => toast.message)).toEqual([
        'Notifications on. Choose the events in Settings.',
      ]),
    );
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('never shows again on this device once dismissed, for this account', async () => {
    await setup();
    expect(offer()?.textContent).toContain('your CI fails');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    });
    expect(offer()).toBeNull();
    expect(settings.value.notifications.enabled).toBe(false);
    await waitFor(async () =>
      expect(await getItem('panelState')).toMatchObject({ notifyOfferDismissed: true }),
    );
  });

  it('stays hidden when it was dismissed before', async () => {
    await setup({ panelState: { login: 'octocat', foldedGroups: [], notifyOfferDismissed: true } });
    expect(offer()).toBeNull();
  });

  it('stays hidden while notifications are on', async () => {
    const notifications = { ...DEFAULT_SETTINGS.notifications, enabled: true };
    await setup({ settings: { ...DEFAULT_SETTINGS, notifications } });
    expect(offer()).toBeNull();
  });
});

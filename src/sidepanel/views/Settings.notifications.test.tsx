import { act, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../../lib/storage/settings';
import { fakeChrome } from '../../test/chrome';
import { group, open, saved, toggle } from './Settings.test-support';

/** Notifications on, with an event and the quiet hours set away from their defaults. */
const chosen = {
  ...defaultSettings().notifications,
  enabled: true,
  events: { ...defaultSettings().notifications.events, ci_failed: false },
  quietHours: { enabled: true, start: '22:00', end: '08:00' },
};

describe('SettingsView', () => {
  describe('notifications', () => {
    it('turns on the events that ask something of you, and keeps the others under More events', async () => {
      await open('notifications', {
        notifications: { ...defaultSettings().notifications, enabled: true },
      });
      const notifications = group('Notifications and badge');
      const asking = within(notifications.getByRole('list', { name: 'Notify me when' }));
      expect(asking.getAllByRole('switch')).toHaveLength(4);
      for (const name of ['Review requested', 'CI fails', 'Changes requested', 'Ready to merge'])
        expect(asking.getByRole('switch', { name }).getAttribute('aria-checked')).toBe('true');

      const more = notifications.getByText('More events').closest('details') as HTMLDetailsElement;
      expect(more.open).toBe(false);
      fireEvent.click(notifications.getByText('More events'));
      expect(more.open).toBe(true);
      const others = within(notifications.getByRole('list', { name: 'More events' }));
      expect(others.getAllByRole('switch')).toHaveLength(6);
      for (const box of others.getAllByRole('switch'))
        expect(box.getAttribute('aria-checked')).toBe('false');
      fireEvent.click(toggle('CI passes', notifications));
      fireEvent.click(toggle('Merged', notifications));
      fireEvent.click(toggle('CI fails', notifications));
      await waitFor(async () => {
        const { events } = (await saved()).notifications;
        expect(events.ci_passed).toBe(true);
        expect(events.merged).toBe(true);
        expect(events.ci_failed).toBe(false);
      });
    });

    it('keeps the toolbar badge beside desktop notifications', async () => {
      await open('notifications');
      const notifications = group('Notifications and badge');
      fireEvent.change(notifications.getByLabelText('Toolbar badge'), {
        target: { value: 'unseen' },
      });
      await waitFor(async () => expect((await saved()).badge).toBe('unseen'));
      await waitFor(() =>
        expect(notifications.getByText(/changes you have not looked at/)).toBeTruthy(),
      );
    });

    it('reveals notification options only when enabled, retaining the saved choices', async () => {
      await open('notifications', { notifications: chosen });
      const notifications = group('Notifications and badge');
      fireEvent.click(toggle('Desktop notifications', notifications));
      await waitFor(() =>
        expect(notifications.queryByRole('switch', { name: 'CI fails' })).toBeNull(),
      );
      expect(notifications.queryByRole('switch', { name: 'Quiet hours' })).toBeNull();
      expect(notifications.queryByRole('button', { name: 'Send test notification' })).toBeNull();
      expect((await saved()).notifications.enabled).toBe(false);
      fireEvent.click(toggle('Desktop notifications', notifications));
      await waitFor(() =>
        expect(notifications.getByRole('switch', { name: 'CI fails' })).toBeTruthy(),
      );
      expect(toggle('CI fails', notifications).getAttribute('aria-checked')).toBe('false');
      expect((await saved()).notifications).toEqual(chosen);
    });

    it('sets quiet hours that cross midnight', async () => {
      await open('notifications', {
        notifications: { ...defaultSettings().notifications, enabled: true },
      });
      const notifications = group('Notifications and badge');
      expect(notifications.queryByLabelText('From')).toBeNull();

      fireEvent.click(toggle('Quiet hours', notifications));
      expect(await notifications.findByLabelText('From')).toBeTruthy();
      expect(notifications.getByText(/crosses midnight/)).toBeTruthy();

      fireEvent.input(notifications.getByLabelText('From'), { target: { value: '23:30' } });
      fireEvent.input(notifications.getByLabelText('Until'), { target: { value: '06:15' } });
      await waitFor(async () =>
        expect((await saved()).notifications.quietHours).toEqual({
          enabled: true,
          start: '23:30',
          end: '06:15',
        }),
      );
      fireEvent.input(notifications.getByLabelText('Until'), { target: { value: '23:45' } });
      await waitFor(() => expect(notifications.queryByText(/crosses midnight/)).toBeNull());
    });

    it('ignores a time that is not complete', async () => {
      await open('notifications', {
        notifications: {
          ...defaultSettings().notifications,
          enabled: true,
          quietHours: { enabled: true, start: '22:00', end: '08:00' },
        },
      });
      fireEvent.input(group('Notifications and badge').getByLabelText('From'), {
        target: { value: '' },
      });
      expect((await saved()).notifications.quietHours.start).toBe('22:00');
    });

    it('shows a test notification with the Prowl icon and says so', async () => {
      await open('notifications', {
        notifications: { ...defaultSettings().notifications, enabled: true },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Send test notification' }));
      });
      const [shown] = [...fakeChrome().__state.notifications.values()];
      expect(shown?.id).toMatch(/^test:\d+$/);
      expect(shown?.options).toMatchObject({
        type: 'basic',
        title: 'Prowl test notification',
        iconUrl: 'chrome-extension://prowl-test-extension/icons/icon-128.png',
      });
      expect(screen.getByText('Test notification sent.')).toBeTruthy();
    });

    it('says when Chrome could not show it', async () => {
      await open('notifications', {
        notifications: { ...defaultSettings().notifications, enabled: true },
      });
      vi.spyOn(chrome.notifications, 'create').mockRejectedValue(new Error('denied'));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Send test notification' }));
      });
      expect(screen.getByText('Could not show a notification.')).toBeTruthy();
    });
  });
});

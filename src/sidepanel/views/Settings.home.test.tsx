import { act, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../lib/storage/settings';
import { fakeChrome } from '../../test/chrome';
import { navigate } from '../state/router';
import { open } from './Settings.test-support';

describe('settings home', () => {
  const rows = () =>
    within(screen.getByRole('navigation', { name: 'Settings' })).getAllByRole('link');
  const row = (label: string) =>
    rows().find((link) => link.querySelector('.settings-nav__label')?.textContent === label);
  const summary = (label: string) =>
    row(label)?.querySelector('.settings-nav__summary')?.textContent;

  it('lists every page with what it is set to now', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Settings');
    expect(
      rows().map((link) =>
        [...link.querySelectorAll('[class*="label"], [class*="summary"]')].map(
          (s) => s.textContent,
        ),
      ),
    ).toEqual([
      ['Sections', '2 shown'],
      ['Repositories', 'Every repository'],
      ['Notifications and badge', 'Off'],
      ['Display', 'Recently updated'],
      ['Keyboard shortcuts', 'On'],
      ['Refresh', 'Every 2 min'],
      ['On-device AI in Chrome', 'Off'],
      ['Privacy and permissions', 'Sync off'],
      ['octocat', 'Classic personal access token'],
    ]);
  });

  it('sets notifications, theme and card size without opening a page', async () => {
    await open();
    fireEvent.click(screen.getByRole('switch', { name: 'Notifications' }));
    await waitFor(() => expect(summary('Notifications and badge')).toMatch(/^\d events$/));
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }));
    await waitFor(async () => {
      const { settings } = await chrome.storage.local.get('settings');
      expect(settings).toMatchObject({
        theme: 'dark',
        density: 'compact',
        notifications: { enabled: true },
      });
    });
  });

  it('names the key that opens Prowl on the shortcuts row', async () => {
    fakeChrome().__state.commands[0] = { name: '_execute_action', shortcut: 'Ctrl+Shift+P' };
    await open();
    await waitFor(() => expect(summary('Keyboard shortcuts')).toBe('Ctrl+Shift+P'));
  });

  it('follows the settings as they change', async () => {
    await open(undefined, {
      sections: defaultSettings().sections.map((s) => ({ ...s, enabled: false })),
      repoInclude: ['acme', 'octo/docs'],
      repoExclude: ['acme/legacy'],
    });
    expect(summary('Sections')).toBe('None');
    expect(summary('Repositories')).toBe('acme, octo/docs · 1 excluded');
    await act(async () => {
      await chrome.storage.local.set({ sync: { enabled: true, error: null } });
    });
    expect(summary('Privacy and permissions')).toBe('Sync on');
  });

  it('moves focus to the title of the page opened, and back to its row', async () => {
    await open();
    await act(() => navigate('settings', 'refresh'));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Refresh' }));
    fireEvent.click(screen.getByRole('link', { name: 'Back to settings' }));
    await waitFor(() => expect(document.activeElement).toBe(row('Refresh')));
    expect(location.hash).toBe('#/settings');
  });

  it('goes back to the home on Escape, except from a field', async () => {
    await open('display');
    fireEvent.keyDown(screen.getByLabelText('Theme'), { key: 'Escape' });
    expect(location.hash).toBe('#/settings/display');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(location.hash).toBe('#/settings');
    // The home has nothing to close.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(location.hash).toBe('#/settings');
  });

  it('shows the version and opens the documentation, privacy and source on GitHub', async () => {
    await open();
    const about = within(screen.getByRole('contentinfo'));
    expect(about.getByText('Version 0.0.0-test')).toBeTruthy();
    const links = about.getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      'Documentation',
      'Privacy',
      'Source code',
    ]);
    for (const link of links) fireEvent.click(link);
    expect(fakeChrome().__state.createdTabs).toEqual([
      { url: 'https://github.com/aemard/prowl#readme' },
      { url: 'https://github.com/aemard/prowl/blob/main/docs/privacy.md' },
      { url: 'https://github.com/aemard/prowl' },
    ]);
  });
});

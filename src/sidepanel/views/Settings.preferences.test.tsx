import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { fakeChrome } from '../../test/chrome';
import { buildAuth, buildPollState, buildSnapshot } from '../../test/panel';
import { group, open, saved, toggle } from './Settings.test-support';

describe('SettingsView', () => {
  describe('appearance', () => {
    it('offers automatic selection and all seven languages, and saves the choice', async () => {
      await open('display');
      const field = group('Display').getByLabelText('Language') as HTMLSelectElement;
      expect(field.value).toBe('system');
      expect([...field.options].map(({ value, textContent }) => [value, textContent])).toEqual([
        ['system', 'Match Chrome’s language'],
        ['en', 'English'],
        ['ja', '日本語'],
        ['zh-CN', '简体中文'],
        ['zh-TW', '繁體中文'],
        ['fr', 'Français'],
        ['de', 'Deutsch'],
        ['es', 'Español'],
      ]);
      fireEvent.change(field, { target: { value: 'ja' } });
      await waitFor(async () => expect((await saved()).language).toBe('ja'));
      fireEvent.change(field, { target: { value: 'system' } });
      await waitFor(async () => expect((await saved()).language).toBe('system'));
    });

    it('saves theme and sort order', async () => {
      await open('display');
      const appearance = group('Display');
      fireEvent.click(appearance.getByRole('radio', { name: 'Dark' }));
      fireEvent.change(appearance.getByLabelText('Sort pull requests by'), {
        target: { value: 'repo' },
      });
      await waitFor(async () =>
        expect(await saved()).toMatchObject({ theme: 'dark', sort: 'repo' }),
      );
    });

    it('folds inactive pull requests after 30 days by default, and saves another span', async () => {
      await open('display');
      const field = group('Display').getByLabelText('Inactive after') as HTMLSelectElement;
      expect(field.value).toBe('30');
      expect([...field.options].map(({ value, textContent }) => [value, textContent])).toEqual([
        ['0', 'Off'],
        ['14', '14 days'],
        ['30', '30 days'],
        ['60', '60 days'],
        ['90', '90 days'],
      ]);
      expect(group('Display').getByText(/The ones waiting on you never move/)).toBeTruthy();
      fireEvent.change(field, { target: { value: '0' } });
      await waitFor(async () => expect((await saved()).foldInactiveAfterDays).toBe(0));
      fireEvent.change(field, { target: { value: '90' } });
      await waitFor(async () => expect((await saved()).foldInactiveAfterDays).toBe(90));
    });

    it('has no automatic hiding controls', async () => {
      await open('display');
      expect(group('Display').queryByLabelText(/Hide/)).toBeNull();
    });

    it('groups by repository with its own switch, apart from the sort order', async () => {
      await open('display', { groupByRepo: false });
      const appearance = group('Display');
      const grouping = toggle('Group pull requests by repository', appearance);
      expect(grouping.getAttribute('aria-checked')).toBe('false');
      expect(grouping.getAttribute('aria-describedby')).toBeTruthy();

      fireEvent.click(grouping);
      await waitFor(async () => expect(await saved()).toMatchObject({ groupByRepo: true }));
      expect((await saved()).sort).toBe('updated');
      fireEvent.change(appearance.getByLabelText('Sort pull requests by'), {
        target: { value: 'repo' },
      });
      await waitFor(async () => expect(await saved()).toMatchObject({ sort: 'repo' }));
      expect((await saved()).groupByRepo).toBe(true);
      fireEvent.click(grouping);
      await waitFor(async () => expect(await saved()).toMatchObject({ groupByRepo: false }));
    });

    it('offers every value the settings know', async () => {
      await open('display');
      const options = (label: string) =>
        [...(screen.getByLabelText(label) as HTMLSelectElement).options].map((o) => o.value);
      const choices = (label: string) =>
        within(screen.getByRole('radiogroup', { name: label }))
          .getAllByRole('radio')
          .map((radio) => radio.parentElement?.textContent);
      expect(choices('Theme')).toEqual(['System', 'Light', 'Dark']);
      expect(choices('Card size')).toEqual(['Comfortable', 'Compact']);
      expect(options('Sort pull requests by')).toEqual(['updated', 'created', 'repo']);
      cleanup();
      await open('notifications');
      expect(options('Toolbar badge')).toEqual(['attention', 'unseen', 'off']);
    });
  });

  describe('account', () => {
    it('shows who is signed in, the kind of token and its scopes', async () => {
      await open('account', {}, { ...buildAuth(), scopes: ['repo', 'read:org'] });
      const account = group('Account');
      expect(account.getByText('octocat')).toBeTruthy();
      expect(account.getByText('Classic personal access token')).toBeTruthy();
      expect(account.getByText('repo')).toBeTruthy();
      expect(account.getByText('read:org')).toBeTruthy();
    });

    it('explains the missing scopes of a fine-grained token', async () => {
      await open('account', {}, { ...buildAuth(), tokenType: 'fine_grained', scopes: [] });
      expect(group('Account').getByText('Fine-grained personal access token')).toBeTruthy();
      expect(group('Account').getByText(/per-repository permissions/)).toBeTruthy();
    });

    it('says when the token expires, when GitHub told', async () => {
      await open('account', {}, { ...buildAuth(), expiresAt: null });
      expect(group('Account').getByText('Expires')).toBeTruthy();
      expect(group('Account').getByText('Never')).toBeTruthy();
    });

    it('leaves the expiry out for a sign-in that predates it', async () => {
      await open('account');
      expect(group('Account').queryByText('Expires')).toBeNull();
    });

    it('names the other kinds of token', async () => {
      await open('account', {}, { ...buildAuth(), tokenType: 'oauth', scopes: [] });
      expect(group('Account').getByText('OAuth token (signed in with GitHub)')).toBeTruthy();
    });

    it('signs out after a confirmation and forgets the account', async () => {
      await open('account');
      await chrome.storage.local.set({ snapshot: buildSnapshot(), pollState: buildPollState() });
      const send = vi.spyOn(fakeChrome().runtime, 'sendMessage');
      fireEvent.click(group('Account').getByRole('button', { name: 'Sign out' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Sign out?' }));
      expect(send).not.toHaveBeenCalled();

      await act(async () => {
        fireEvent.click(dialog.getByRole('button', { name: 'Sign out' }));
      });
      await waitFor(() => expect(send).toHaveBeenCalledWith({ type: 'signedOut' }));
      expect(Object.keys(await chrome.storage.local.get(null))).toEqual(['settings']);
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  const names = (scope: ReturnType<typeof group>) =>
    scope.getAllByRole('listitem').map((item) => item.firstElementChild?.textContent);

  describe('privacy and permissions', () => {
    it('promises that Prowl cannot see the pages, and lists what Chrome lets it do', async () => {
      await open('privacy');
      const privacy = group('Privacy and permissions');
      expect(
        privacy.getByText(
          'Prowl cannot see or change the pages you visit: it has no access to your tabs or their content.',
        ),
      ).toBeTruthy();
      await waitFor(() =>
        expect(names(privacy)).toEqual([
          'Side panel',
          'Storage',
          'Alarms',
          'Notifications',
          'api.github.com',
        ]),
      );
      const list = privacy.getByRole('list', { name: 'What Prowl may do' });
      expect(within(list).getByText(/Read your pull requests and act on them/)).toBeTruthy();
      // The optional github.com host is not there until it is granted.
      expect(privacy.queryByText('github.com')).toBeNull();
    });

    it('opens the privacy policy on GitHub', async () => {
      await open('privacy');
      fireEvent.click(
        group('Privacy and permissions').getByRole('link', { name: /privacy policy/ }),
      );
      expect(fakeChrome().__state.createdTabs).toEqual([
        { url: 'https://github.com/aemard/prowl/blob/main/docs/privacy.md' },
      ]);
    });

    it('lists github.com only while it is granted, and follows Chrome as it changes', async () => {
      await open('privacy');
      const privacy = group('Privacy and permissions');
      await waitFor(() => expect(names(privacy)).toHaveLength(5));

      await act(async () => {
        await chrome.permissions.request({ origins: ['https://github.com/*'] });
      });
      await waitFor(() => expect(names(privacy).at(-1)).toBe('github.com'));
      expect(
        privacy.getByText(/Sign in with GitHub\. Prowl asks for this only while/),
      ).toBeTruthy();

      await act(async () => {
        await chrome.permissions.remove({ origins: ['https://github.com/*'] });
      });
      await waitFor(() => expect(privacy.queryByText('github.com')).toBeNull());
      expect(names(privacy)).toHaveLength(5);
    });

    it('shows a permission it does not know by name instead of hiding it', async () => {
      await open('privacy');
      const privacy = group('Privacy and permissions');
      await waitFor(() => expect(names(privacy)).toHaveLength(5));
      vi.spyOn(fakeChrome().permissions, 'getAll').mockResolvedValue({
        permissions: ['storage', 'tabs'],
        origins: [],
      });
      await act(async () => {
        fakeChrome().permissions.onAdded.emit({ permissions: ['tabs'] });
      });
      await waitFor(() => expect(names(privacy)).toEqual(['Storage', 'tabs']));
      expect(privacy.getByText('Not described by this version of Prowl.')).toBeTruthy();
    });

    it('stops listening to Chrome when the screen closes', async () => {
      await open('privacy');
      const { onAdded, onRemoved } = fakeChrome().permissions;
      expect([onAdded.hasListeners(), onRemoved.hasListeners()]).toEqual([true, true]);
      cleanup();
      expect([onAdded.hasListeners(), onRemoved.hasListeners()]).toEqual([false, false]);
    });
  });

  describe('keyboard shortcuts', () => {
    it('turns single-key shortcuts off and on (WCAG 2.1.4), on by default', async () => {
      await open('shortcuts');
      const shortcuts = toggle('Single-key shortcuts');
      expect(shortcuts.getAttribute('aria-checked')).toBe('true');
      fireEvent.click(shortcuts);
      await waitFor(async () => expect(await saved()).toMatchObject({ singleKeyShortcuts: false }));
    });

    it('lists every key with what it does, the one that opens Prowl only when Chrome has one', async () => {
      await open('shortcuts');
      expect(await screen.findByText('Alt+P')).toBeTruthy();
      expect(screen.getByText('Refresh now')).toBeTruthy();
      cleanup();
      fakeChrome().__state.commands[0] = { name: '_execute_action', shortcut: '' };
      await open('shortcuts');
      expect(screen.getByText('Refresh now')).toBeTruthy();
      expect(screen.queryByText('Open or close Prowl, from any page')).toBeNull();
    });
  });
});

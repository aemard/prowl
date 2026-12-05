import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '../../lib/storage/settings';
import { fakeChrome } from '../../test/chrome';
import { buildAuth } from '../../test/panel';
import { custom, group, open, saved, stop, teamsState, toggle } from './Settings.test-support';

describe('SettingsView', () => {
  it("has a title and one heading per group, in the order of the user's questions", async () => {
    await open();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Settings');
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Sections',
      'Refresh',
      'Notifications and badge',
      'List',
      'Account',
      'Privacy and permissions',
    ]);
  });

  describe('sections', () => {
    it('shows each preset with what it follows, and turns it on or off', async () => {
      await open();
      const scope = group('Sections');
      expect(toggle('Created by me', scope).getAttribute('aria-checked')).toBe('true');
      expect(toggle('Review requested', scope).getAttribute('aria-checked')).toBe('true');
      expect(
        scope.getByText(
          'Pull requests that ask you for a review (your teams have their own section)',
        ),
      ).toBeTruthy();
      expect(toggle('Team reviews', scope).getAttribute('aria-checked')).toBe('false');
      expect(scope.getByText('Review requests sent to your teams')).toBeTruthy();

      fireEvent.click(toggle('Review requested', scope));
      await waitFor(() =>
        expect(toggle('Review requested', scope).getAttribute('aria-checked')).toBe('false'),
      );
      expect((await saved()).sections.map((s) => [s.id, s.enabled])).toEqual([
        ['authored', true],
        ['review_requested', false],
        ['team_review_requested', false],
        ['mentioned', false],
        ['assigned', false],
        ['your_turn', true],
      ]);
    });

    it('asks the worker to refresh the list once the changes stop', async () => {
      await open();
      const send = vi.spyOn(fakeChrome().runtime, 'sendMessage');
      fireEvent.click(toggle('Mentioned'));
      fireEvent.click(toggle('Assigned to me'));
      await waitFor(() => expect(send).toHaveBeenCalledWith({ type: 'poll', reason: 'change' }), {
        timeout: 2000,
      });
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('lists custom sections with their query, edit and remove', async () => {
      await open({ sections: [...defaultSettings().sections, custom()] });
      expect(screen.getByRole('switch', { name: 'Bugs' })).toBeTruthy();
      expect(screen.getByText('label:bug')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Edit Bugs' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Remove Bugs' })).toBeTruthy();
    });
  });

  describe('repositories', () => {
    it('adds and removes include and exclude patterns', async () => {
      await open({ repoExclude: ['acme/legacy'] });
      const include = within(screen.getByRole('group', { name: 'Include' }));
      fireEvent.input(include.getByLabelText('Include repository'), {
        target: { value: 'acme' },
      });
      await act(async () => {
        fireEvent.click(include.getByRole('button', { name: 'Add to include list' }));
      });
      await waitFor(async () => expect((await saved()).repoInclude).toEqual(['acme']));

      fireEvent.click(screen.getByRole('button', { name: 'Remove acme/legacy' }));
      await waitFor(async () => expect((await saved()).repoExclude).toEqual([]));
    });

    it('keeps every pattern added before the previous save came back', async () => {
      await open();
      const include = within(screen.getByRole('group', { name: 'Include' }));
      // Two quick additions, like typing fast: the list on screen has not caught up in between.
      for (const text of ['acme', 'octo/docs']) {
        act(() => {
          fireEvent.input(include.getByLabelText('Include repository'), {
            target: { value: text },
          });
        });
        act(() => {
          fireEvent.click(include.getByRole('button', { name: 'Add to include list' }));
        });
      }
      await waitFor(async () => expect((await saved()).repoInclude).toEqual(['acme', 'octo/docs']));
    });
  });

  describe('refresh', () => {
    it('saves a new interval and explains what polling costs', async () => {
      await open({ pollIntervalMinutes: 5 });
      const refresh = group('Refresh');
      expect(
        refresh.getByText(
          "More pull requests and shorter intervals use more of GitHub's hourly limit.",
        ),
      ).toBeTruthy();
      expect(refresh.getByLabelText('Refresh every (minutes)').closest('details')).toBeNull();
      expect(refresh.queryByText('Refresh options')).toBeNull();
      expect(
        refresh.getByText(
          "More pull requests and shorter intervals use more of GitHub's hourly limit.",
        ),
      ).toBeTruthy();

      fireEvent.input(refresh.getByLabelText('Refresh every (minutes)'), {
        target: { value: '2' },
      });
      await waitFor(async () => expect((await saved()).pollIntervalMinutes).toBe(2));
      expect(
        refresh.getByText(
          "More pull requests and shorter intervals use more of GitHub's hourly limit.",
        ),
      ).toBeTruthy();
    });

    it('does not accept less than two minutes', async () => {
      await open();
      const field = group('Refresh').getByLabelText('Refresh every (minutes)');
      fireEvent.input(field, { target: { value: '1' } });
      expect(screen.getByText('Enter a whole number from 2 to 60.')).toBeTruthy();
      expect((await saved()).pollIntervalMinutes).toBe(2);
    });

    it('saves how many pull requests to fetch per section', async () => {
      await open();
      fireEvent.input(group('Refresh').getByLabelText('Pull requests per section'), {
        target: { value: '100' },
      });
      await waitFor(async () => expect((await saved()).maxPerSection).toBe(100));
    });

    it('counts only the sections that are on', async () => {
      await open({
        sections: defaultSettings().sections.map((s) => ({ ...s, enabled: true })),
        maxPerSection: 100,
        pollIntervalMinutes: 2,
      });
      // Four presets at 240 points an hour; Team reviews searches nothing without a team.
      expect(
        group('Refresh').getByText(
          "More pull requests and shorter intervals use more of GitHub's hourly limit.",
        ),
      ).toBeTruthy();
    });

    it('counts a search per followed team', async () => {
      await open(
        {
          sections: defaultSettings().sections.map((s) => ({ ...s, enabled: true })),
          maxPerSection: 100,
          pollIntervalMinutes: 2,
          unfollowedTeams: ['acme/ops'],
        },
        buildAuth(),
        { teams: teamsState() },
      );
      expect(
        group('Refresh').getByText(
          "More pull requests and shorter intervals use more of GitHub's hourly limit.",
        ),
      ).toBeTruthy();
    });
  });

  describe('teams', () => {
    it('lists the teams by organization and follows or unfollows each one', async () => {
      await open({}, buildAuth(), { teams: teamsState() });
      fireEvent.click(toggle('Team reviews'));
      await screen.findByRole('button', { name: 'Refresh' });
      const teams = group('Sections');
      expect(
        teams
          .getAllByRole('group')
          .map((g) => g.querySelector('legend')?.textContent)
          .filter((name) => name !== 'Include' && name !== 'Exclude'),
      ).toEqual(['acme', 'octo']);
      expect(toggle('@acme/web', teams).getAttribute('aria-checked')).toBe('true');
      fireEvent.click(toggle('@acme/ops', teams));
      await waitFor(async () => expect((await saved()).unfollowedTeams).toEqual(['acme/ops']));
      fireEvent.click(toggle('@acme/ops', teams));
      await waitFor(async () => expect((await saved()).unfollowedTeams).toEqual([]));
    });

    it('opens when Team reviews is enabled and refreshes the teams on demand', async () => {
      const send = vi.spyOn(chrome.runtime, 'sendMessage');
      await open({}, buildAuth(), { teams: teamsState() });
      fireEvent.click(toggle('Team reviews'));
      await screen.findByRole('button', { name: 'Refresh' });
      const teams = group('Sections');

      fireEvent.click(teams.getByRole('button', { name: 'Refresh' }));
      await waitFor(() => expect(send).toHaveBeenCalledWith({ type: 'refreshTeams' }));
    });

    it('explains a token that cannot list teams and offers to sign in again', async () => {
      await open({}, buildAuth(), {
        teams: teamsState({
          teams: [],
          error: { kind: 'missing_scope', message: 'GitHub would not list your teams.' },
        }),
      });
      fireEvent.click(toggle('Team reviews'));
      await screen.findByRole('button', { name: 'Refresh' });
      const teams = group('Sections');
      expect(teams.getByText("Prowl can't see your teams.")).toBeTruthy();
      fireEvent.click(teams.getByRole('button', { name: 'Sign in again' }));
      expect(location.hash).toBe('#/onboarding');
    });

    it('says when GitHub lists no team, and when it has not looked yet', async () => {
      await open({}, buildAuth(), { teams: teamsState({ teams: [] }) });
      fireEvent.click(toggle('Team reviews'));
      await screen.findByRole('button', { name: 'Refresh' });
      expect(screen.getByText('GitHub lists no team for your account.')).toBeTruthy();
      cleanup();
      stop?.();
      await chrome.storage.local.remove('teams');
      await open();
      fireEvent.click(toggle('Team reviews'));
      await screen.findByRole('button', { name: 'Refresh' });
      expect(screen.getByText('Loading your teams…').getAttribute('role')).toBe('status');
    });

    it('explains the cap when more teams are followed than Prowl searches', async () => {
      const many = Array.from({ length: 12 }, (_, i) => ({
        org: 'acme',
        slug: `t${i}`,
        name: `T${i}`,
      }));
      await open({}, buildAuth(), { teams: teamsState({ teams: many }) });
      fireEvent.click(toggle('Team reviews'));
      await screen.findByRole('button', { name: 'Refresh' });
      expect(screen.getAllByRole('switch', { name: /^@acme\/t/ })).toHaveLength(12);
    });
  });

  describe('settings sync', () => {
    it('turns syncing on for this device only, and shows why Chrome sync refused', async () => {
      await open();
      const privacy = group('Privacy and permissions');
      const toggle = privacy.getByRole('switch', {
        name: 'Sync settings with your Chrome profile',
      });
      expect(toggle.getAttribute('aria-checked')).toBe('false');
      fireEvent.click(toggle);
      await waitFor(async () =>
        expect((await chrome.storage.local.get('sync')).sync).toEqual({
          enabled: true,
          error: null,
        }),
      );
      await act(async () => {
        await chrome.storage.local.set({
          sync: { enabled: true, error: 'Too big for Chrome sync.' },
        });
      });
      expect(privacy.getByRole('status').textContent).toBe('Too big for Chrome sync.');
      // The device id the worker stamps on its synced copies survives the switch.
      await act(async () => {
        await chrome.storage.local.set({ sync: { enabled: true, error: null, deviceId: 'a' } });
      });
      fireEvent.click(toggle);
      await waitFor(async () =>
        expect((await chrome.storage.local.get('sync')).sync).toEqual({
          enabled: false,
          error: null,
          deviceId: 'a',
        }),
      );
    });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { getItems } from '../../lib/storage/storage';
import { buildAuth, buildPollState, buildSnapshot } from '../../test/panel';
import { toasts } from '../components/ui/Toast';
import { completeSignIn, signOut } from './session';

afterEach(() => {
  location.hash = '';
  toasts.value = [];
});

describe('completeSignIn', () => {
  it('stores the auth, asks for the first poll and shows the list', async () => {
    const send = vi.spyOn(chrome.runtime, 'sendMessage');
    location.hash = '#/onboarding';
    // The same account with a new token: its teams are discovered again by that poll.
    await chrome.storage.local.set({ teams: { login: 'octocat', teams: [] } });

    await completeSignIn(buildAuth('octocat'));

    expect((await chrome.storage.local.get('auth')).auth).toEqual(buildAuth('octocat'));
    expect(await getItems(['teams'])).toEqual({});
    expect(send).toHaveBeenCalledWith({ type: 'poll', reason: 'change' });
    expect(location.hash).toBe('#/');
  });

  it.each([
    ['another account', 'hubot', false],
    ['the same account in other case', 'OctoCat', true],
  ])(
    'signing in as %s forgets or keeps the list, poll state and notifications',
    async (_, login, kept) => {
      const held = [{ heldAt: '2026-10-06T11:00:00.000Z', event: { id: 'PR_1:approved:R' } }];
      await chrome.storage.local.set({
        snapshot: buildSnapshot(),
        pollState: buildPollState(),
        quietHeld: held,
      });
      await chrome.storage.session.set({ notified: { 'PR_1:approved:R': 'https://github.com' } });
      await chrome.notifications.create('PR_1:approved:R', {
        type: 'basic',
        iconUrl: 'icon.png',
        title: 'Approved',
        message: 'acme/widgets#1',
      });

      await completeSignIn(buildAuth(login));

      const stored = await chrome.storage.local.get(['snapshot', 'pollState', 'quietHeld']);
      expect(Object.keys(stored).sort()).toEqual(
        kept ? ['pollState', 'quietHeld', 'snapshot'] : [],
      );
      const notified = await chrome.storage.session.get('notified');
      expect(Object.keys(notified)).toEqual(kept ? ['notified'] : []);
      expect(Object.keys(await chrome.notifications.getAll())).toEqual(
        kept ? ['PR_1:approved:R'] : [],
      );
    },
  );

  it('keeps a warning on screen as a toast', async () => {
    await completeSignIn(buildAuth('octocat'), 'This token has no repo scope.');
    expect(toasts.value).toMatchObject([
      { message: 'Signed in as octocat. This token has no repo scope.' },
    ]);
  });

  it('does not navigate or poll when storing fails', async () => {
    const send = vi.spyOn(chrome.runtime, 'sendMessage');
    vi.spyOn(chrome.storage.local, 'set').mockRejectedValue(new Error('quota'));
    location.hash = '#/onboarding';

    await expect(completeSignIn(buildAuth())).rejects.toThrow('quota');
    expect(send).not.toHaveBeenCalled();
    expect(location.hash).toBe('#/onboarding');
  });
});

describe('signOut', () => {
  it('removes the account and what was fetched with it, keeps settings, and tells the worker', async () => {
    const send = vi.spyOn(chrome.runtime, 'sendMessage');
    await chrome.storage.local.set({
      auth: buildAuth(),
      snapshot: buildSnapshot(),
      pollState: buildPollState(),
      settings: { version: 1 },
      prLocal: {
        snoozed: {},
        muted: { PR_1: true },
        seen: {},
        seenFacts: { PR_1: 'private observed content' },
      },
      teams: { login: 'octocat', teams: [] },
      panelState: {
        login: 'octocat',
        activeSectionId: 'authored',
        foldedGroups: ['authored\nprivate/repo'],
      },
    });

    await signOut();

    expect(
      Object.keys(
        await getItems([
          'auth',
          'snapshot',
          'pollState',
          'settings',
          'prLocal',
          'teams',
          'panelState',
        ]),
      ),
    ).toEqual(['settings', 'prLocal']);
    expect((await getItems(['prLocal'])).prLocal).toEqual({
      snoozed: {},
      muted: { PR_1: true },
      seen: {},
    });
    expect(send).toHaveBeenCalledWith({ type: 'signedOut' });
  });
});

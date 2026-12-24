/** The service worker bundles no catalog: Chrome's, or the chosen one once read. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeChrome } from '../test/chrome';
import { bundleEnglish, messageLocale, setLanguage, t } from './i18n';

const catalog = (code: string) =>
  readFileSync(resolve(import.meta.dirname, `../../public/_locales/${code}/messages.json`), 'utf8');

beforeEach(async () => {
  await setLanguage('system');
  bundleEnglish({});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => new Response(catalog(new URL(url).pathname.split('/')[2] ?? ''))),
  );
});
afterEach(() => setLanguage('system'));

describe('messages in the service worker', () => {
  it('reads Chrome’s catalog in automatic mode, fetching nothing', async () => {
    fakeChrome().__state.locale = 'fr';
    expect(t('settings')).toBe('Paramètres');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fetches English when it is chosen over a translated browser', async () => {
    fakeChrome().__state.locale = 'fr';
    const loading = setLanguage('en');
    // Until the catalog is read, Chrome's stands in.
    expect(t('settings')).toBe('Paramètres');
    await loading;
    expect(t('settings')).toBe('Settings');
    expect(messageLocale()).toBe('en');
    expect(fetch).toHaveBeenCalledWith(chrome.runtime.getURL('_locales/en/messages.json'));
  });

  it('falls back to Chrome’s catalog when the chosen one cannot be read or lacks a message', async () => {
    fakeChrome().__state.locale = 'de';
    vi.mocked(fetch).mockResolvedValueOnce(new Response('', { status: 404 }));
    await setLanguage('ja');
    expect(t('settings')).toBe('Einstellungen');
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ languageTag: { message: 'ja' } }));
    await setLanguage('fr');
    expect(messageLocale()).toBe('ja');
    expect(t('settings')).toBe('Einstellungen');
  });

  it.each([
    ['answered with an error', () => Promise.resolve(new Response('', { status: 500 }))],
    ['unreachable', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('reads a catalog again after a read that was %s', async (_, failure) => {
    fakeChrome().__state.locale = 'de';
    vi.mocked(fetch).mockImplementationOnce(failure);
    await setLanguage('fr');
    expect(t('settings')).toBe('Einstellungen');
    await setLanguage('fr');
    expect(t('settings')).toBe('Paramètres');
    expect(fetch).toHaveBeenCalledTimes(2);
    // A catalog read stays read.
    await setLanguage('fr');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

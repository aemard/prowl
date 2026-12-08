import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { bundleEnglish } from '../lib/i18n';
import { defaultSettings } from '../lib/storage/settings';
import { getItem, setItem } from '../lib/storage/storage';
import { fakeChrome } from '../test/chrome';
import { buildAuth } from '../test/panel';
import { checkFastLane } from './fastLane';

const french = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../public/_locales/fr/messages.json'), 'utf8'),
);

it('words a failure it stores in the chosen language, in a worker that bundles none', async () => {
  bundleEnglish({});
  fakeChrome().__state.locale = 'en';
  await setItem('auth', buildAuth());
  await setItem('settings', { ...defaultSettings(), language: 'fr' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.includes('/_locales/') ? Response.json(french) : new Response('', { status: 401 }),
    ),
  );
  await checkFastLane();
  expect((await getItem('pollState'))?.lastError).toEqual({
    kind: 'unauthorized',
    message: french.githubRespondedWithHttp.message.replace('$P1$', '401'),
    status: 401,
  });
});

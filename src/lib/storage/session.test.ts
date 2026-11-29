import { describe, expect, it } from 'vitest';
import { buildAuth } from '../../test/panel';
import { withSignedIn } from './session';
import { setItem } from './storage';

describe('withSignedIn', () => {
  const run = (auth = buildAuth()) => withSignedIn(auth, async () => 'ran');

  it('runs for the stored sign-in, even rewritten as another object', async () => {
    await setItem('auth', { ...buildAuth(), scopes: ['repo', 'read:org'] });
    expect(await run()).toBe('ran');
  });

  it('skips a sign-out and a new sign-in, even with the same token', async () => {
    expect(await run()).toBeUndefined();
    await setItem('auth', { ...buildAuth(), createdAt: '2026-10-06T09:00:00.000Z' });
    expect(await run()).toBeUndefined();
    await setItem('auth', buildAuth('hubot'));
    expect(await run()).toBeUndefined();
  });
});

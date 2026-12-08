import { describe, expect, it } from 'vitest';
import { buildAuth } from '../test/panel';
import { sameLogin, sameSignIn } from './login';

describe('sameLogin', () => {
  it('ignores case, as GitHub does, and never matches a missing login', () => {
    expect(sameLogin('OctoCat', 'octocat')).toBe(true);
    expect(sameLogin('hubot', 'octocat')).toBe(false);
    expect(sameLogin(undefined, 'octocat')).toBe(false);
    expect(sameLogin(null, 'octocat')).toBe(false);
  });
});

describe('sameSignIn', () => {
  it('is the same account signed in at the same time, whatever the object', () => {
    const auth = buildAuth();
    const shouted = { ...auth, viewer: { ...auth.viewer, login: auth.viewer.login.toUpperCase() } };
    expect(sameSignIn(auth, shouted)).toBe(true);
    expect(sameSignIn(auth, { ...auth, createdAt: '2026-11-29T00:00:00.000Z' })).toBe(false);
    expect(sameSignIn(auth, undefined)).toBe(false);
  });
});

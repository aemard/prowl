import { render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { activityKey } from '../../lib/activity';
import type { PullRequest } from '../../lib/model';
import { buildPullRequest } from '../../test/panel';
import { newsSince, useNews } from './prNews';

const AT = '2026-10-06T12:00:00.000Z';
const review = (author: string, state: 'approved' | 'commented', isBot = false) => ({
  id: `${author}-${state}`,
  author,
  isBot,
  state,
  submittedAt: AT,
});
const checks = (state: 'failure' | 'success' | 'pending') => ({
  ...buildPullRequest().checks,
  state,
});
const alice = { login: 'alice', avatarUrl: '', isBot: false };

describe('newsSince', () => {
  const before = buildPullRequest({ author: alice, checks: checks('pending'), reviews: [] });
  const news = (change: Partial<PullRequest>) =>
    newsSince({ ...before, ...change }, activityKey(before), 'me');

  it.each<[string, Partial<PullRequest>, string[]]>([
    ['an approval', { reviews: [review('bob', 'approved')] }, ['bob approved']],
    ['the viewer’s own approval', { reviews: [review('Me', 'approved')] }, []],
    ['a bot’s comment-only review', { reviews: [review('ci', 'commented', true)] }, []],
    [
      'a comment',
      { commentCount: 9, lastHumanComment: { author: 'bob', createdAt: AT } },
      ['bob commented'],
    ],
    ['a comment by a bot alone', { commentCount: 9, lastHumanComment: null }, []],
    [
      'red CI on a new push',
      { headSha: 'new', checks: checks('failure') },
      ['CI failed', 'New commits'],
    ],
    ['green CI', { checks: checks('success') }, ['CI passed']],
    ['only a label or a title', { title: 'Renamed' }, []],
  ])('says what changed: %s', (_, change, expected) => {
    expect(news(change)).toEqual(expected);
  });

  it('does not tell authors about their own pushes', () => {
    const mine = { ...before, author: { ...alice, login: 'me' } };
    expect(newsSince({ ...mine, headSha: 'new' }, activityKey(mine), 'me')).toEqual([]);
  });

  it('says a draft became ready', () => {
    const draft = { ...before, isDraft: true };
    expect(newsSince(before, activityKey(draft), 'me')).toEqual(['Ready for review']);
  });

  it.each([undefined, 'not json', '[]', '{}'])(
    'has nothing to say without readable facts: %s',
    (facts) => {
      expect(newsSince(before, facts, 'me')).toEqual([]);
    },
  );
});

describe('useNews', () => {
  const Probe = ({ pr, unseen, facts }: { pr: PullRequest; unseen: boolean; facts: string }) => (
    <p role="note">{useNews(pr, unseen, facts, 'me').join(', ')}</p>
  );

  it('keeps the words after the card is marked seen, until it changes again', () => {
    const old = buildPullRequest({ checks: checks('pending') });
    const pr = { ...old, checks: checks('failure') };
    const { rerender } = render(<Probe pr={pr} unseen facts={activityKey(old)} />);
    expect(screen.getByRole('note').textContent).toBe('CI failed');
    rerender(<Probe pr={pr} unseen={false} facts={activityKey(pr)} />);
    expect(screen.getByRole('note').textContent).toBe('CI failed');
    rerender(<Probe pr={{ ...pr, title: 'x' }} unseen={false} facts={activityKey(pr)} />);
    expect(screen.getByRole('note').textContent).toBe('');
  });
});

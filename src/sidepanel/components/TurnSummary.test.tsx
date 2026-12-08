import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { buildPullRequest, buildSnapshotOf } from '../../test/panel';
import { TurnSummary } from './TurnSummary';

const failing = {
  state: 'failure',
  total: 1,
  passed: 0,
  failed: 1,
  pending: 0,
  neutral: 0,
} as const;
const me = { login: 'octocat', avatarUrl: '', isBot: false };
const HOUR = 60 * 60 * 1000;

describe('TurnSummary', () => {
  it('says how long the oldest has waited, as a duration, in the singular for one', () => {
    const red = buildPullRequest({ author: me, checks: failing });
    const snapshot = buildSnapshotOf({ authored: [red] });
    const since = Date.parse(red.lastCommitAt ?? red.updatedAt);
    const { container, rerender } = render(
      <TurnSummary snapshot={snapshot} now={since + 5 * HOUR} />,
    );
    expect(container.textContent?.trim()).toBe('1 waiting on you · oldest 5 hours.');
    rerender(<TurnSummary snapshot={snapshot} now={since + 49 * HOUR} />);
    expect(container.textContent?.trim()).toBe('1 waiting on you · oldest 2 days.');
  });

  it('says nothing when nothing waits', () => {
    const { container } = render(
      <TurnSummary snapshot={buildSnapshotOf({ authored: [] })} now={Date.now()} />,
    );
    expect(container.textContent).toBe('');
  });
});

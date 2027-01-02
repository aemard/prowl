import { fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checks, checksResponse, fullRun } from '../../../tests/fixtures/checks';
import { jsonResponse } from '../../../tests/fixtures/http';
import { buildAuth, buildPullRequest } from '../../test/panel';
import { changes, changesKey } from '../state/changes';
import { checkGroups } from '../state/checks';
import { auth } from '../state/store';
import { Actions } from './Actions';

let answer: () => Response;
const onLine = vi.fn();
const pr = buildPullRequest();
const show = () => render(<Actions pr={pr} id="d" onLine={onLine} />);

beforeEach(() => {
  auth.value = buildAuth();
  answer = () => jsonResponse({ data: checksResponse() });
  vi.stubGlobal('fetch', async () => answer());
});
afterEach(() => {
  checkGroups.value = {};
  changes.value = {};
  auth.value = undefined;
});

describe('Actions', () => {
  it('opens what failed, with its errors, and folds the rest', async () => {
    show();
    const ci = await screen.findByRole('region', { name: 'CI' });
    const open = [...ci.querySelectorAll('details')].map((run) => run.open);
    expect(open).toEqual([true, false, false]);
    expect(ci.querySelector('.run')?.textContent).toContain(
      "src/checkout/session.ts:41TS2304: Cannot find name 'useEffect'.",
    );
    expect(ci.querySelector('.run')?.textContent).toMatch(/Failed.*build.*1m 15s.*Required/);
    expect(screen.getByRole('region', { name: 'Checks' }).textContent).toContain('Deployed to');
  });

  it('goes from an error to its line, when the pull request changes that file', async () => {
    const file = { path: 'src/checkout/session.ts', additions: 0, deletions: 0, rows: [] };
    changes.value = { [pr.id]: { key: changesKey(pr), loading: false, files: [file] } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'src/checkout/session.ts:41' }));
    expect(onLine).toHaveBeenCalledWith({ path: file.path, line: 41 });
  });

  it.each([
    [42_000, '42s'],
    [3_600_000, '1h'],
    [3_725_000, '1h 2m'],
  ])('writes %i ms as %s', async (ms, text) => {
    const startedAt = '2026-10-05T09:00:00Z';
    const completedAt = new Date(Date.parse(startedAt) + ms).toISOString();
    const run = fullRun('CI', 'a', 'SUCCESS', { startedAt, completedAt, steps: null });
    answer = () => jsonResponse({ data: checksResponse([run]) });
    show();
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it('says when there are no checks, or only some of them', async () => {
    answer = () => jsonResponse({ data: checksResponse([]) });
    const { unmount } = show();
    await screen.findByText(/^(No checks|This token)/);
    unmount();
    checkGroups.value = {};
    answer = () => jsonResponse({ data: checksResponse(checks(), 'more') });
    show();
    expect(await screen.findByText(/Some details are only on GitHub/)).toBeTruthy();
  });

  it('tries again after an error', async () => {
    answer = () => jsonResponse({ message: 'Server Error' }, { status: 500 });
    show();
    await screen.findByText('Could not load');
    answer = () => jsonResponse({ data: checksResponse() });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('region', { name: 'CI' })).toBeTruthy();
  });
});

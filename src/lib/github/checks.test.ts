import { describe, expect, it, vi } from 'vitest';
import { checksResponse, fullRun } from '../../../tests/fixtures/checks';
import { jsonResponse } from '../../../tests/fixtures/http';
import { fetchChecks } from './checks';
import { createGitHubClient } from './client';

const read = (...pages: unknown[]) => {
  const fetch = vi.fn(async () => jsonResponse({ data: pages.shift() }));
  const client = createGitHubClient({ token: 't', apiUrl: 'https://api.test', fetch });
  return fetchChecks(client, 'PR_1');
};

describe('fetchChecks', () => {
  it('groups the checks by workflow, a failing one first, with steps, times and errors', async () => {
    const { groups, complete } = await read(checksResponse());
    expect(complete).toBe(true);
    expect(groups.map(({ name, checks }) => [name, checks.map((c) => c.name)])).toEqual([
      ['CI', ['build', 'lint', 'unit tests']],
      ['Docs', ['preview']],
      ['', ['ci/legacy-deploy']],
    ]);
    const [build, , running] = groups[0]?.checks ?? [];
    expect(build).toMatchObject({
      state: 'failed',
      required: true,
      ms: 75_000,
      reports: [
        { path: 'src/checkout/session.ts', line: 41, message: expect.stringContaining('TS2304') },
        { path: undefined, message: 'Process completed with exit code 2.', isError: true },
      ],
    });
    expect(build?.steps.map(({ state, ms }) => [state, ms])).toEqual([
      ['passed', 2000],
      ['passed', 21_000],
      ['failed', 52_000],
      ['neutral', 0],
    ]);
    expect(running).toMatchObject({ state: 'pending', ms: undefined });
    expect(groups[2]?.checks[0]?.title).toBe('Deployed to staging');
  });

  it('reads the next pages, and names the app of a check outside Actions', async () => {
    const other = fullRun('', 'coverage', 'NEUTRAL', {
      checkSuite: { app: { name: 'Codecov' }, workflowRun: null },
      steps: null,
      annotations: {
        nodes: [{ path: 'a.ts', message: 'm', annotationLevel: 'WARNING', location: null }],
      },
    });
    const { groups } = await read(
      checksResponse([fullRun('CI', 'a')], 'next'),
      checksResponse([fullRun('CI', 'b'), other, { ...other, checkSuite: null }]),
    );
    expect(groups.map(({ name, checks }) => [name, checks.length])).toEqual([
      ['CI', 2],
      ['Codecov', 1],
      ['', 1],
    ]);
    expect(groups[1]?.checks[0]?.reports).toEqual([
      { path: 'a.ts', line: undefined, message: 'm', isError: false },
    ]);
  });

  it('stops after five pages, and says so', async () => {
    const pages = Array.from({ length: 5 }, () => checksResponse([], 'next'));
    expect(await read(...pages)).toEqual({ groups: [], complete: false });
  });

  it('has nothing for a commit without checks, and fails on a pull request that is gone', async () => {
    const empty = { node: { commits: { nodes: [{ commit: { statusCheckRollup: null } }] } } };
    expect(await read(empty)).toEqual({ groups: [], complete: true });
    await expect(read({ node: null })).rejects.toThrow(/available/);
  });
});

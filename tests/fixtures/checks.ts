/** `ProwlChecks` data, for unit tests and the E2E mock. */
import type { FullCheckRunNode, FullStatusNode } from '../../src/lib/github/checks';
import { MOCK_ORIGIN } from '../e2e/mock-github/server';
import { checkRunNode, statusContextNode } from './github';

const at = (seconds: number) => new Date(Date.UTC(2026, 9, 5, 9, 0, seconds)).toISOString();
/** Steps one after the other: name, seconds, and how it ended. */
const stepsOf = (...steps: [string, number, string?][]) => {
  let start = 0;
  return steps.map(([name, seconds, conclusion = 'SUCCESS']) => {
    const startedAt = at(start);
    start += seconds;
    return { name, status: 'COMPLETED', conclusion, startedAt, completedAt: at(start) };
  });
};

export const fullRun = (
  workflow: string,
  name: string,
  state = 'SUCCESS',
  overrides: Partial<FullCheckRunNode> = {},
): FullCheckRunNode => ({
  ...checkRunNode(name, state, {
    detailsUrl: `${MOCK_ORIGIN}/acme/web/actions/runs/1/job/${encodeURIComponent(name)}`,
  }),
  id: `${workflow}/${name}`,
  title: null,
  startedAt: at(0),
  completedAt: at(75),
  checkSuite: { app: { name: 'GitHub Actions' }, workflowRun: { workflow: { name: workflow } } },
  steps: { nodes: stepsOf(['Set up job', 2], ['Run', 73]) },
  annotations: { nodes: [] },
  ...overrides,
});

export const checksResponse = (
  nodes: (FullCheckRunNode | FullStatusNode)[] = checks(),
  endCursor: string | null = null,
) => ({
  node: {
    commits: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              contexts: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes },
            },
          },
        },
      ],
    },
  },
});

/** Two workflows, the second with two failures, and a commit status. */
export const checks = () => [
  fullRun('Docs', 'preview', 'SKIPPED', { completedAt: at(0), steps: { nodes: [] } }),
  fullRun('CI', 'build', 'FAILURE', {
    isRequired: true,
    steps: {
      nodes: stepsOf(
        ['Set up job', 2],
        ['Install', 21],
        ['Build', 52, 'FAILURE'],
        ['Upload', 0, 'SKIPPED'],
      ),
    },
    annotations: {
      nodes: [
        {
          path: 'src/checkout/session.ts',
          message: "TS2304: Cannot find name 'useEffect'.",
          annotationLevel: 'FAILURE',
          location: { start: { line: 41 } },
        },
        {
          path: '.github',
          message: 'Process completed with exit code 2.',
          annotationLevel: 'FAILURE',
          location: { start: { line: 18 } },
        },
      ],
    },
  }),
  fullRun('CI', 'lint'),
  fullRun('CI', 'unit tests', 'IN_PROGRESS', { completedAt: null }),
  {
    ...statusContextNode('ci/legacy-deploy'),
    id: 'status',
    description: 'Deployed to staging',
  },
];

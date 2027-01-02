/** `ProwlDiscussion` data, for unit tests and the E2E mock. */
import { MOCK_ORIGIN } from '../e2e/mock-github/server';
import { reactableNode } from './reactions';

const message = (author: string, bodyHTML: string, createdAt: string, n: number) => ({
  ...reactableNode(`IC_${n}`, n === 3 ? { THUMBS_UP: [1] } : {}),
  author: { __typename: author.endsWith('-bot') ? 'Bot' : 'User', login: author },
  bodyHTML,
  createdAt,
  url: `${MOCK_ORIGIN}/acme/web/pull/2481#issuecomment-${n}`,
});

export const discussionResponse = (overrides: Record<string, unknown> = {}) => ({
  node: {
    ...reactableNode('PR_1', { ROCKET: [2] }),
    bodyHTML: `<p>The cart reducers computed totals twice. Checkout now asks the
<a href="${MOCK_ORIGIN}/acme/api/pull/912">payment session API</a> for them.</p>
<h2>How to test</h2>
<ul>
<li class="task-list-item"><input type="checkbox" checked disabled> Pay with a saved card</li>
<li class="task-list-item"><input type="checkbox" disabled> Reload in the middle of a payment</li>
</ul>
<div class="highlight"><pre><span class="pl-k">const</span> session <span class="pl-k">=</span> <span class="pl-en">useCheckout</span>(cart);</pre></div>`,
    comments: {
      totalCount: 2,
      nodes: [
        message(
          'bob',
          '<p>Does the badge still update when <code>lines</code> is empty?</p>',
          '2026-10-05T09:00:00Z',
          1,
        ),
        message(
          'octocat',
          '<p>Yes, <code>countLines</code> returns 0.</p>',
          '2026-10-05T11:00:00Z',
          3,
        ),
      ],
    },
    reviews: {
      totalCount: 2,
      nodes: [
        message(
          'alice',
          '<p>The old session is still created on every render.</p>',
          '2026-10-05T10:00:00Z',
          2,
        ),
        message('bob', '', '2026-10-05T12:00:00Z', 4),
      ],
    },
    ...overrides,
  },
});

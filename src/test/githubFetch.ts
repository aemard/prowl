/** Stubs the global `fetch` for the panel's GitHub reads: a card's detail, a stack's heads. */
import { vi } from 'vitest';
import { detailNode, detailResponse } from '../../tests/fixtures/github';
import { jsonResponse } from '../../tests/fixtures/http';
import { stackHeadsResponse } from '../../tests/fixtures/stacks';
import type { DetailData } from '../lib/github/detailQuery';
import { buildPullRequest } from './panel';

type Answer = DetailData['node'] | Response;

/**
 * Every request is answered with `respond(variables)`: a PR node (wrapped like GitHub would), or
 * a `Response` for failures. Returns the mock, whose calls are the requests sent.
 */
export function stubDetailFetch(
  respond: (variables: Record<string, unknown>) => Answer | Promise<Answer> = () => detailNode(),
) {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === 'GET' && _url.includes('/rules/branches/')) return jsonResponse([]);
    const out = await respond(JSON.parse(String(init.body)).variables);
    return out instanceof Response ? out : jsonResponse({ data: detailResponse(out) });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/**
 * Stubs `fetch` for a stack merge: `ProwlStackHeads` answers each id with `heads[id]` (read when
 * asked, so a test may change it), else the head `buildPullRequest` gives, and the listed ids as
 * the open bottom of the top's stack; any other request gets
 * `answer()`. `merges()` are the calls but the heads reads.
 */
export function stubStackMergeFetch(answer: () => Response, heads: Record<string, string> = {}) {
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (!url.endsWith('/graphql')) return answer();
    const { ids, top } = JSON.parse(String(init.body)).variables as { ids: string[]; top: string };
    const stack = { id: 'S', number: 1, size: ids.length, baseRefName: 'main' };
    const nodes = ids.map((id, at) => ({
      id,
      headRefOid: heads[id] ?? buildPullRequest().headSha,
      state: 'OPEN',
      stackEntry: { position: at + 1, stack },
    }));
    return jsonResponse({ data: stackHeadsResponse(ids, top, nodes) });
  });
  vi.stubGlobal('fetch', fetch);
  const merges = () => fetch.mock.calls.filter(([url]) => !url.endsWith('/graphql'));
  return { fetch, merges };
}

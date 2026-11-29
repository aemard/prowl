/**
 * The one HTTP client for GitHub (GraphQL and REST). It runs in the service worker and the
 * side panel, so it only uses `fetch` and `AbortController`. It never retries: the poller owns
 * backoff. Every failure is a `GitHubError`; the token is masked in everything it carries.
 */
import { t } from '../i18n';
import { classifyGraphQLType, classifyHttpStatus, GitHubError } from './errors';
import { headerCount, resetAtFromHeaders } from './rateLimit';

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface GitHubClientOptions {
  token: string;
  /** API base URL without a trailing slash, e.g. `https://api.github.com`. */
  apiUrl: string;
  /** Defaults to the global `fetch`, looked up on every call. */
  fetch?: FetchLike;
}

/** A field GitHub could not resolve in partial data: its message, and its `path` when given. */
export type PartialError = { message: string; path: readonly unknown[] | null };
type GraphQLOptions = { partial?: boolean; onPartialErrors?: (errors: PartialError[]) => void };

/** Per-request REST options. */
export interface RestOptions {
  /** Extra request headers, e.g. `If-Modified-Since`. */
  headers?: Record<string, string>;
  /** `X-GitHub-Api-Version` for an endpoint documented only under a newer version. */
  apiVersion?: string;
  /** Statuses outside 2xx that answer the request instead of failing it (304, 409...). */
  accept?: number[];
}

export interface GitHubClient {
  /**
   * Runs a GraphQL operation and returns its `data`. GitHub answers 200 even when a field
   * failed, so any entry in `errors` throws, unless `partial` is set and `data` came back
   * too (a deleted node, an org that requires SAML): then the partial data is returned, and
   * `onPartialErrors` gets the errors (messages token masked, ending with their path) to tell
   * the holes apart.
   * Mutations must stay strict, their payload is null when they fail.
   */
  graphql<T>(
    query: string,
    variables?: Record<string, unknown>,
    options?: GraphQLOptions,
  ): Promise<T>;
  /** Calls a REST endpoint (`path` starts with `/`). Resolves to `undefined` for empty bodies. */
  rest<T = void>(
    method: HttpMethod,
    path: string,
    body?: unknown,
    options?: RestOptions,
  ): Promise<T>;
  /** Like `rest`, plus the status and headers (e.g. `x-oauth-scopes` of `GET /user`). */
  restResponse<T = void>(
    method: HttpMethod,
    path: string,
    body?: unknown,
    options?: RestOptions,
  ): Promise<{ data: T; headers: Headers; status: number }>;
}

const TIMEOUT_MS = 20_000;
/**
 * The REST version Prowl is written against. GitHub supports a version for at least 24 months
 * after its successor ships, and none of 2026-03-10's breaking changes touch what Prowl reads;
 * an endpoint documented only under a newer version passes `apiVersion` (see decisions.md).
 */
export const API_VERSION = '2022-11-28';
/** GitHub: without `retry-after`, wait at least a minute after a secondary rate limit. */
const SECONDARY_RETRY_SECONDS = 60;
const MAX_MESSAGE_LENGTH = 300;
const unexpected = () => t('githubReturnedAnUnexpectedResponse');
const UNPARSEABLE = Symbol('unparseable');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** Text from GitHub is untrusted: mask the token, bound the length. */
const clean = (text: string, token: string) =>
  (token === '' ? text : text.split(token).join('[redacted]')).slice(0, MAX_MESSAGE_LENGTH);

function fail(kind: GitHubError['kind'], message: string, status: number, headers: Headers) {
  let retryAfterSeconds = headerCount(headers, 'retry-after');
  let resetAt: string | null = null;
  if (kind === 'rate_limited') {
    if (headerCount(headers, 'x-ratelimit-remaining') === 0) resetAt = resetAtFromHeaders(headers);
    if (retryAfterSeconds === null && resetAt === null) retryAfterSeconds = SECONDARY_RETRY_SECONDS;
  }
  return new GitHubError(kind, message, { status, resetAt, retryAfterSeconds });
}

function httpError({ status, headers }: Response, payload: unknown, token: string) {
  const message =
    isRecord(payload) && typeof payload.message === 'string' ? clean(payload.message, token) : '';
  const limited =
    headerCount(headers, 'x-ratelimit-remaining') === 0 ||
    headerCount(headers, 'retry-after') !== null;
  const kind = classifyHttpStatus(status, { limited, message });
  return fail(kind, message || t('githubRespondedWithHttp', status), status, headers);
}

async function send(
  { token, apiUrl, fetch: fetchImpl }: GitHubClientOptions,
  method: HttpMethod,
  path: string,
  body: unknown,
  rest: RestOptions | null,
) {
  const headers: Record<string, string> = {
    ...rest?.headers,
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
  };
  if (rest) headers['X-GitHub-Api-Version'] = rest.apiVersion ?? API_VERSION;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    response = await (fetchImpl ?? ((input, init) => fetch(input, init)))(`${apiUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      // GET responses are cacheable for a minute; polling and re-reads need fresh data.
      cache: 'no-store',
      // The token authenticates; a host permission would otherwise attach the site's cookies.
      credentials: 'omit',
      signal: controller.signal,
    });
    text = await response.text();
  } catch {
    // The cause is dropped on purpose: whatever fetch threw may mention the request.
    throw new GitHubError(
      'network',
      timedOut
        ? t('githubDidNotRespondWithinSeconds', TIMEOUT_MS / 1000)
        : t('couldNotReachGithub'),
    );
  } finally {
    clearTimeout(timer);
  }

  let payload: unknown;
  try {
    payload = text === '' ? undefined : JSON.parse(text);
  } catch {
    payload = UNPARSEABLE;
  }
  // An accepted status is an answer, e.g. 304 to a conditional read: nothing changed.
  const accepted = rest?.accept?.includes(response.status) === true;
  if (!response.ok && !accepted) throw httpError(response, payload, token);
  return { response, payload };
}

async function readGraphQL<T>(
  client: GitHubClientOptions,
  query: string,
  variables: Record<string, unknown> = {},
  { partial = false, onPartialErrors }: GraphQLOptions = {},
) {
  const { response, payload } = await send(client, 'POST', '/graphql', { query, variables }, null);
  const { status, headers } = response;
  if (!isRecord(payload)) throw fail('server', unexpected(), status, headers);
  const { data, errors } = payload;
  const list: unknown[] = Array.isArray(errors) ? errors : [];
  const partialData = partial && isRecord(data) && list.length > 0;
  // Partial data never hides a refusal about the token or the budget.
  const refusal = partialData
    ? list.find(
        (error) =>
          isRecord(error) &&
          ['unauthorized', 'rate_limited'].includes(classifyGraphQLType(error.type)),
      )
    : list[0];
  if (refusal !== undefined) {
    const { type, message } = isRecord(refusal) ? refusal : ({} as Record<string, unknown>);
    throw fail(
      classifyGraphQLType(type),
      typeof message === 'string' && message
        ? clean(message, client.token)
        : t('githubReturnedAnError'),
      status,
      headers,
    );
  }
  if (partialData) {
    onPartialErrors?.(
      list.flatMap((error) => {
        if (!isRecord(error) || typeof error.message !== 'string') return [];
        const path = Array.isArray(error.path) ? error.path : null;
        const where = path ? ` (${clean(path.join('.'), client.token)})` : '';
        return [{ message: clean(error.message, client.token) + where, path }];
      }),
    );
  }
  if (!isRecord(data)) throw fail('server', t('githubReturnedNoData'), status, headers);
  return data as T;
}

export function createGitHubClient({
  token,
  apiUrl,
  fetch: fetchImpl,
}: GitHubClientOptions): GitHubClient {
  const client = { token, apiUrl: apiUrl.replace(/\/+$/, ''), fetch: fetchImpl };
  async function restResponse<T = void>(
    method: HttpMethod,
    path: string,
    body?: unknown,
    options: RestOptions = {},
  ) {
    const { response, payload } = await send(client, method, path, body, options);
    if (payload === UNPARSEABLE)
      throw fail('server', unexpected(), response.status, response.headers);
    return { data: payload as T, headers: response.headers, status: response.status };
  }
  return {
    graphql<T>(query: string, variables?: Record<string, unknown>, options?: GraphQLOptions) {
      return readGraphQL<T>(client, query, variables, options);
    },
    async rest<T = void>(method: HttpMethod, path: string, body?: unknown, options?: RestOptions) {
      return (await restResponse<T>(method, path, body, options)).data;
    },
    restResponse,
  };
}

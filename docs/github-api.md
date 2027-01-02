# GitHub API

Every read and write Prowl sends to GitHub, how answers are mapped, and what they cost. Start
with [architecture.md](architecture.md); this page is for looking things up.

## Operations

- GraphQL reads, each a named operation: `ProwlSearch` (`TEAM_SEARCH_QUERY` adds team fields for
  the team section), `ProwlPullRequest` (one by id, for the full page when no section has it),
  `ProwlMergeState`, `ProwlNodes` (`queries.ts`), `ProwlPullRequestDetail`
  (`detailQuery.ts`), `ProwlReviewThreads` (`threads.ts`), `ProwlPullRequestText`
  (`fetchPullRequestText.ts`), `ProwlFailedSuites` (`maintenanceActions.ts`), `ProwlStackHeads`
  (`stackMerge.ts`), `ProwlViewer` (`auth/pat.ts`). Every read but `ProwlFailedSuites`,
  `ProwlStackHeads` and `ProwlViewer` (one-off: a re-run, a stack merge, a sign-in) ends with `rateLimit { limit remaining resetAt cost }` (`RATE_LIMIT_FIELDS`).
- GraphQL writes: see [Actions](#actions).
- REST, where GraphQL has no equivalent: `GET .../pulls/{n}/files` and `POST .../pulls/{n}/comments`
  (`files.ts`, the full page's diff), `GET .../commits/{sha}` and `GET .../compare/{a}...{b}`
  (`commits.ts`, one part of it), `GET /user` (scopes in `x-oauth-scopes`, token expiry),
  `GET /user/teams` (GraphQL has no "my teams" across organizations), `GET /notifications`
  (conditional, the fast lane), `GET /repos/{o}/{r}/rules/branches/{branch}` (on expand),
  `POST .../actions/runs/{id}/rerun-failed-jobs` and `POST .../check-suites/{id}/rerequest`,
  `PUT .../pulls/{n}/merge-async` and `GET` on its operation.
- The device flow posts to `{webUrl}/login/device/code` and `{webUrl}/login/oauth/access_token`
  (scope `repo read:org`).
- Every `Team` field needs `read:org` and would fail the whole query for a `repo`-only token, so
  only `TEAM_SEARCH_QUERY` selects one, and a refusal retries the shared query.

## GitHub client

`createGitHubClient({ token, apiUrl, fetch? })` (`client.ts`) returns `graphql`, `rest` and
`restResponse` (with headers). It sends `Authorization: Bearer`, `X-GitHub-Api-Version`
(`2022-11-28`, or a request's `apiVersion`), a 20 s timeout and `cache: 'no-store'`; it does not
retry (the poller owns backoff) and throws only `GitHubError` (`kind`, `status`, `resetAt`,
`retryAfterSeconds`). A REST call lists the non-2xx statuses that answer it (`accept`: 304, 409).

| Response | Kind |
|---|---|
| 401 | `unauthorized` |
| 429; 403 with `x-ratelimit-remaining: 0`, `retry-after` or a "rate limit" / "abuse detection" message | `rate_limited` |
| other 403, 451 | `forbidden` |
| 404, 410 | `not_found` |
| other 4xx | `validation` |
| 5xx, unusable 2xx body, non-2xx below 400 | `server` |
| fetch rejects, body fails, timeout | `network` |
| GraphQL `errors`: `RATE_LIMITED`, `FORBIDDEN` / `INSUFFICIENT_SCOPES`, `NOT_FOUND`, `UNPROCESSABLE`, other | `rate_limited`, `forbidden`, `not_found`, `validation`, `graphql` |

`retryAfterSeconds` defaults to 60 when GitHub gave neither a reset nor `retry-after` (its advice
for secondary limits). GraphQL answers 200 even when a field failed: `graphql` throws on the
first error unless the read passes `{ partial: true }` (searches, `nodes(ids:)`, the detail),
which keeps the data that came back; authentication and quota errors always throw. Mutations are
strict, since their payload is null when they fail.

The panel's own reads (a card's detail, its conversations, the text on-device AI reads) use
`readClient` (`src/sidepanel/state/readClient.ts`): during a rate-limit wait (`rateLimitWaitEnd`)
it refuses them before any request, with the banner's "Rate limited until …". An error backoff
does not hold them. Actions keep `createGitHubClient`: a person stands behind each write, and
GitHub refuses one it cannot take.

## Searches

`src/lib/github/search.ts` turns a `Section` into a search string. Every query starts with
`is:pr` (AND / OR / NOT combine words, never qualifiers, so it cannot be OR-ed away).

| Section | Query |
|---|---|
| `authored` | `is:pr is:open author:@me archived:false` |
| `review_requested` | `is:pr is:open user-review-requested:@me archived:false` |
| `review_requested`, second search | `is:pr is:open reviewed-by:@me -author:@me -review:approved archived:false`, one page: kept only when the viewer asked for changes on a commit that is no longer the head (`latestReviews.commit.oid`, `addReReviews`), as GitHub ends a request once it is answered |
| `team_review_requested` | `is:pr is:open team-review-requested-user:@me archived:false` (one search for all teams) |
| The search field (`typedSearchQuery`) | `is:pr <text> involves:@me sort:updated-desc`, no `is:open`, one page of 25 from the panel; without `involves:@me` when the text has a qualifier saying whose or where; `@login` becomes `author:login` |
| `mentioned` | `is:pr is:open mentions:@me archived:false` |
| `assigned` | `is:pr is:open assignee:@me archived:false` |
| `custom` | `is:pr <query>` |

- `fetchPullRequests` appends `sort:updated-desc` unless a custom query has its own `sort:`, so
  the PRs kept are the most recently updated.
- `buildSearchQuery` appends `repo:` / `user:` for `repoInclude` and `-repo:` / `-user:` for
  `repoExclude`; a custom query with its own `repo:` / `org:` / `user:` keeps it.
  `filterByRepo` enforces both lists client-side (case-insensitive, exclude wins) and is the
  source of truth: GitHub treats a scope the exclusions cancel out as no scope at all.
- `validateCustomQuery` refuses an empty query, `is:issue` / `type:issue` / `-is:pr`, operators
  between qualifiers only, more than 5 operators or 256 characters of words (GitHub answers 422).
  An invalid custom section is never sent.
- Team section: `teamEvidence.ts` intersects the requested teams with discovered membership
  (parents included) and drops a PR only when membership and requests are complete and every
  requested team of the viewer is in `unfollowedTeams`; missing evidence never excludes a PR.

## Bounded scans and partial results

- A section reads pages of 25 (`PAGE_SIZE`, `fetchSearch.ts`) until `maxPerSection` PRs are kept,
  scanning at most `min(500, max(100, 5 × maxPerSection))` nodes and 20 requests, so pages the
  repository filters reject do not use up the limit. Coverage records whether GitHub has more.
- A search GitHub refuses (`validation`, `not_found`, `forbidden`, `graphql`) or gives up on fails
  its section only (`sectionErrors`); when no search succeeded the poll fails with the first
  failure, a `server` one first, and keeps its backoff (`checkSearches`). A custom query refused
  before any request is not a search. Token, quota and network failures throw.
- A failed page, a stuck cursor or a refused search keeps the pages read plus the section's
  cached members with their team requests (`preserve`), marked `stale`. Unreadable nodes (SAML) keep nothing; the notice
  says why. A null node in `ProwlNodes` (deleted PR) is skipped.
- Should GitHub drop the stack field, the search repeats without it (`withoutStacks`): a change to
  that feature costs the stacks, never the list.
- Missing open PRs go through `ProwlNodes`, 100 ids per query: merged or closed ones stay one
  poll with `state` and `closedBy` (`mergedBy`, else the latest `ClosedEvent` actor); still-open
  ones only stopped matching and are dropped.

## Mapping

`mapPullRequest.ts` is the only reader of raw PR JSON. Rules that are contracts:

- **Checks** come from `checkRunCountsByState` + `statusContextCountsByState`, never
  `statusCheckRollup.state`. failed: FAILURE, ERROR, TIMED_OUT, STARTUP_FAILURE, ACTION_REQUIRED;
  pending: PENDING, EXPECTED, QUEUED, IN_PROGRESS, WAITING, REQUESTED; passed: SUCCESS; anything
  else neutral. `running` counts only IN_PROGRESS / QUEUED runs and PENDING statuses (what the CI
  watch follows); `rerunnable` only FAILURE / TIMED_OUT / STARTUP_FAILURE runs (`RERUNNABLE`, what
  "Re-run failed" restarts). State: failure, else pending, else success, else none.
- **Enums** are lower-cased when known, else `unknown` (`state`: `open`). A null `reviewDecision`
  is `none` (no review required), so an unrecognized value is never read as "no requirement".
- **Bots**: `isBot` when `__typename` is `Bot` or the login ends with `[bot]`.
- `lastComment` is the latest issue comment (for `activityKey`); `lastHumanComment` the latest
  non-bot one of the last 20 (`COMMENTS_READ`, so CI reports after a question do not hide it).
- `lastCommitAt` is the head commit's `committedDate` (renewed by rebase, amend, update branch).
- `viewerCanMerge` is `viewerPermission` `WRITE`, `MAINTAIN` or `ADMIN` (GraphQL has no
  `viewerCanMerge`, and `viewerCanUpdate` is also true for an author without write access).
- `requestedReviewers` holds users, bots and mannequins, never teams.
- Labels with a color that is not six hex digits get `NEUTRAL_LABEL_COLOR`.

## Merge facts

The search leaves out `reviewDecision`, `mergeable`, `mergeStateStatus`, `viewerCanUpdate` and the
admin-merge and auto-merge permissions. GitHub evaluates branch rules for each on every read,
about half a second per PR on busy repositories, against its 10 s limit. `ProwlMergeState`
(`fetchMergeState.ts`) reads them apart:

- **Budget.** 10 PRs per request, 20 per poll. Due: new, changed in the search, unknown, or read
  over 15 minutes ago (an hour if snoozed and unchanged). Order: consulted cards, cards on screen,
  other PRs, snoozed PRs, oldest read first; 2 slots go to the oldest reads, so hints cannot
  starve the rest. Deferred PRs keep their facts and are listed in `mergeStateDue`.
- **Carried facts.** A change that cannot move GitHub's verdict (a comment, label, title or
  requested reviewer) keeps the facts (`carriedMergeFacts`), so a ready PR does not leave Your
  turn and come back as news. A new head or base, checks, reviews, conversations or the draft flag
  reset them to `unknown`. A read date never survives a search change (`sameSearchFacts`).
  Residual: the badge counts a reset ready PR out until its batch is read, seconds later.
- **No false news.** A first read is no news: facts never read (`mergeUnread`) count as read now.
  Facts a change reset are compared with their last read (`mergeLastRead`), even when a failed
  poll or the budget stored them unknown meanwhile.
- **Trusted reads only.** Facts for another head (`headRefOid`) are dropped. A same-head `UNKNOWN`
  (GitHub still computing) keeps the carried facts and leaves the PR due (`settledMergeFacts`).
  Nodes a batch's errors name (`nodes.<i>…`) turn unknown and stay due; an error that names no
  node doubts the batch; a hole keeps its baseline.
- **Consulted cards.** `refreshMergeState` (`mergeState.ts`) moves the card up in the poll's
  remaining batches, or reads it alone under `prowl:poll` (facts under a minute old are reused).
  It does not search, move `fetchedAt` or skip a wait; only `unauthorized` and `rate_limited`
  failures (`isPollBudgetFailure`) reach `pollState`.

## Pull request detail

`fetchPullRequestDetail(client, id, pr?)` (`fetchPullRequestDetail.ts`) is the read behind an
expanded card, from the panel only, never polled or stored. `ProwlPullRequestDetail` reads every
check context with `isRequired`, following the cursor up to 5 pages (500) so a failure is never
hidden behind 100 passing checks; reviewers; `branchProtectionRule` (null for rulesets or rules
the token cannot see, so "review required" has no count); the merge queue entry; commit titles;
deployments. The branch rules come from `GET .../rules/branches/{branch}` (rulesets only),
intersected with the repository's methods; unreadable rules keep the repository's methods, and
GitHub decides at merge time. The read is partial: a hole leaves that part empty, a PR gone or
hidden throws `not_found`. `mapPullRequestDetail.ts` sorts checks failed, pending, passed, neutral
and reviewers changes requested, requested, approved, commented, dismissed.

## Actions

What the panel changes on GitHub, as named operations so the E2E mock dispatches on them. Each
function takes the client, resolves once GitHub confirmed and throws `GitHubError` otherwise.

| Function | Operation | GitHub call |
|---|---|---|
| `approve(client, prId, body?, headSha?)` | `ProwlApprove` | `addPullRequestReview`, `APPROVE`, `commitOID` |
| `requestChanges(client, prId, body, headSha?)` | `ProwlRequestChanges` | `addPullRequestReview`, `REQUEST_CHANGES`, message required |
| `comment(client, prId, body)` | `ProwlComment` | `addComment`: a conversation comment, not a review |
| `mergePullRequest(client, prId, { method, headSha, title? })` | `ProwlMerge` | `mergePullRequest`, `expectedHeadOid`, `commitHeadline` (not for rebase) |
| `setAutoMerge(client, prId, method \| null, headSha, title?)` | `ProwlEnableAutoMerge` / `ProwlDisableAutoMerge` | `enablePullRequestAutoMerge` (with `expectedHeadOid`) / `disablePullRequestAutoMerge` |
| `enqueuePullRequest` / `dequeuePullRequest` | `ProwlEnqueue` / `ProwlDequeue` | `enqueuePullRequest` (with `expectedHeadOid`) / `dequeuePullRequest` |
| `rerunFailedChecks(client, prId, headSha)` | `ProwlFailedSuites`, then REST | `rerun-failed-jobs` per failed Actions run, `rerequest` for other failed suites; up to 5 pages of 50 suites before any restart; refused when the head is no longer `headSha` |
| `markReady(client, prId)` | `ProwlMarkReady` | `markPullRequestReadyForReview` |
| `updateBranch(client, prId, headSha, method)` | `ProwlUpdateBranch` | `updatePullRequestBranch`, `MERGE` or `REBASE`, `expectedHeadOid` |
| `fetchChanges(client, pr)` | REST | up to 1000 files with their patch, read by the full page's Changes only; `sha` is the head GitHub compared |
| `fetchCommits(client, prId)` | `ProwlCommits` | the last 100 commits and the one the signed-in person last reviewed |
| `fetchPart(client, pr, part)` | REST | the files of one commit, or between two: 300 at most, and the page says so |
| `commentOnLine(client, pr, sha, place, body)` | REST | one published comment on lines of the diff read at `sha`; GraphQL's equivalent leaves a pending review |
| `sendComments(client, prId, headSha, comments)` | `ProwlSendComments` | `addPullRequestReview`, `COMMENT`, with `threads`; `approve` and `requestChanges` take them too |
| `fetchViewed` / `markViewed` | `ProwlViewedFiles` / `ProwlMarkViewed`, `ProwlUnmarkViewed` | the person's viewed files; missing check marks are the only effect of a failed read |
| `fetchLines(client, pr, path, sha)` | REST | `contents` of a file, for the lines a diff leaves out; refused past 1 MB |
| `fetchChecks(client, prId)` | `ProwlChecks` | up to 250 checks by workflow, with 50 steps and 10 annotations each |
| `fetchDiscussion(client, prId)` | `ProwlDiscussion` | description, last 50 comments and last 50 reviews, as sanitized HTML (`GitHubHtml` builds elements from it) |
| `setReaction(client, id, content, on)` | `ProwlReact` / `ProwlUnreact` (`reactions.ts`) | `addReaction` / `removeReaction`; `REACTABLE_FIELDS` and `reactableOf` read them with what they are on |
| `fetchReviewThreads(client, prId)` | `ProwlReviewThreads` | read on demand, up to 5 pages |
| `resolveThread` / `replyToThread` | `ProwlResolveThread` / `ProwlReplyThread` | `resolveReviewThread` / `addPullRequestReviewThreadReply` |
| `mergeStackUpTo(client, top, members, { method, queue })` | `ProwlStackHeads`, then REST (`stackMerge.ts`) | every listed head and the top's open run read first; `PUT .../pulls/{n}/merge-async` (API 2026-03-10), then polls the operation for a minute; `merged`, `enqueued` or `pending` |

- Messages are trimmed; an empty one or one over 65,536 characters fails as `validation` before
  any request. A payload without the created review or comment, or a merge whose PR is not
  `merged`, is a `server` error, so it never reads as done.
- Stacks merge only through `merge-async` (the GraphQL merge mutations refuse stacked PRs). It
  pins only the top's head, so `MergeDialog` refuses once when any listed head moved in the
  snapshot, and `mergeStackUpTo` reads every listed head from GitHub just before the PUT
  (`ProwlStackHeads`), with the top's stack entries, and refuses on any mismatch
  (`StackChangedError`): a moved head, or open pull requests at or below the top that are not
  exactly the listed run in order (one added, reopened or reordered; a stack of more than 100,
  which it cannot list). Residual: a change in the instant between that read and the PUT. A 409 names an operation already
  pending, which Prowl follows as its own.
- The panel runs every write through `runPrAction` (`state/prActions.ts`): one action per PR at a
  time, a toast or the dialog's own error, then a `change` poll; an outcome that arrives after
  another sign-in is dropped (`sameSignIn`: login and `createdAt`, not the `auth` object, which
  a rewrite for the same sign-in replaces).

## Query cost

The one place for these figures: code comments point here. GitHub counts the requests every
connection could need, divides by 100 and rounds; it prices a page by its `first` arguments, not
by what it returns. `rateLimit.cost` in each response gives the real figure.

| Query | Requests | Points |
|---|---|---|
| `ProwlSearch`, page of 25 | 1 + 25 × 8 connections (labels, latestReviews, reviewRequests, reviewThreads, comments, commits, contexts, stack entries) = 201 | about 2 |
| `ProwlPullRequest`, a search result opened on the full page | 1 + 8 connections = 9 | 1 |
| `ProwlMergeState`, 10 ids | 1 (no connection) | 1 |
| `ProwlNodes`, 100 ids | 1 + 100 (timelineItems) = 101 | 1 |
| `ProwlStackHeads`, before a stack merge | 1 + 1 (the top's stack entries) = 2 | 1 |
| `ProwlPullRequestDetail`, one page, on expand | 1 + 6 (latestReviews, reviewRequests, firstCommit, commits, contexts, deployments) = 7 | 1 |
| `ProwlReviewThreads`, one page, on demand | 1 + 1 + 100 (latest comments) + 100 (opening comment) + 400 (who reacted to each) = 602 | about 6 (an estimate) |
| `ProwlPullRequestText`, on demand | 1 + 4 (comments, reviews, commits, contexts) + 50 (annotations) = 55 | 1 |

Reading the last 20 comments instead of 1 costs nothing: the price counts connections, not nodes.
With the defaults (two sections, up to 50 PRs each, every
2 minutes) a poll costs 4 points when each section fits one page and 8 when both are full: 120
to 240 points an hour (2.4% to 4.8% of 5,000). Four sections of 100 every 2 minutes (32 a poll)
stay under 1,000. `ProwlMergeState` adds about a point per 10 changed PRs. `/user/teams` and
`/notifications` spend the REST budget, a separate pool; a 304 from the inbox is free. Fast-lane
polls cost as much as a scheduled poll, at most one a minute for inbox news and one every
2 minutes for the CI watch.


# Architecture

Prowl is a Chrome extension with no server of its own. It has two halves:

- The **service worker** runs in the background. Every two minutes it asks GitHub for your pull
  requests, compares the answer with the last one, notifies you of what changed and updates the
  number on the toolbar icon.
- The **side panel** is what you see. It shows what the worker stored and sends your actions
  (approve, merge, ...) straight to GitHub.

They never share memory: the worker writes to `chrome.storage.local`, the panel redraws when it
changes. That is why closing the panel, or Chrome stopping the worker, loses nothing.

```
            ┌──────────────────────── chrome.storage.local ─────────────────────────┐
            │ settings · auth · snapshot · pollState · prLocal · teams · panelState │
            └───────▲───────────────────────────────▲───────────────────────────────┘
                    │ write                          │ read + onChanged
┌───────────────────┴───────────┐        ┌───────────┴───────────────────────────┐
│ Service worker (background)   │◀──msg──│ Side panel (Preact)                    │
│ alarms → poll → diff →        │        │ store (signals) ← storage              │
│ notifications + badge         │        │ views: onboarding · list · settings    │
└───────────────┬───────────────┘        │ user actions → GitHub, then poll msg   │
                │ GraphQL / REST          └───────────────┬───────────────────────┘
                ▼                                         ▼
                         api.github.com  (src/lib/github)
```

Where to go next:

| To know | Read |
|---|---|
| What the two halves exchange, store, and call an event | [contracts.md](contracts.md) |
| Which GitHub calls are made, how answers are read, what they cost | [github-api.md](github-api.md) |
| How the background work behaves, and a poll followed step by step | [service-worker.md](service-worker.md) |
| Which helper to call, and the known traps | [patterns.md](patterns.md) |
| Why it is built this way | [decisions.md](decisions.md) |

When a page and the code disagree, the code wins and the page is fixed.

## Responsibilities

| Context | Owns | Never does |
|---|---|---|
| Service worker `src/background/` | Polling schedule (`chrome.alarms`), fetching PRs, diffing snapshots, notifications, badge, writing `snapshot`, `pollState` and `teams` | Render UI |
| Side panel `src/sidepanel/` | Rendering from storage, sign-in, settings, user actions (approve, merge, ...), expanded-card reads | Poll on a timer, write `snapshot` |
| `src/lib/*` | Unit-tested logic shared by both | Touch `chrome.*`, except `src/lib/storage` and `src/lib/i18n.ts` |

After a user action succeeds, the panel sends `{ type: 'poll', reason: 'change' }` and the worker
refreshes the snapshot. The panel's only snapshot changes are optimistic in-memory ones that the
next snapshot replaces.

## Module map

| Path | Purpose | Coverage gate |
|---|---|---|
| `src/lib/model.ts` | Domain types: the contract (re-exports `modelSettings.ts`). Change with care. | n/a |
| `src/lib/env.ts` | Build-time config (API URL, web URL, OAuth client id) | 80% |
| `src/lib/storage/` | Typed `chrome.storage.local`, settings defaults, validation and migrations, local PR state, the session lock | 80% |
| `src/lib/github/` | HTTP client, errors, rate limits, queries and mappers, search builder, team discovery, actions, auth (PAT, device flow) | **95%** |
| `src/lib/diff/` | `diffSnapshots(prev, next, viewer)` → `PrEvent[]`; CI transitions (`checkTransitions.ts`). Pure. | **95%** |
| `src/lib/notify/` | `filterEvents`, notification texts (`messages.ts`), the quiet-hours digest (`quietDigest.ts`). Pure. | 80% |
| `src/lib/badge/` | `computeBadge(snapshot, prLocal, mode, now)` → text, tooltip, danger flag. Pure. | 80% |
| `src/lib/needsYou.ts` | `needsYou`, `needsYouIds`: what a PR needs from the viewer, for the badge and the inactive fold. Pure. | 80% |
| `src/lib/mergeEligibility.ts` | `isReadyToMerge`, `mergeFacts`, `mergeFactsKnown`, `mergeabilityPending`, `failingChecksBlock`, `mergesItself`, `awaitsMerge`: the one merge rule. Pure. | 80% |
| `src/lib/activity.ts` | `activityKey(pr)`: the facts that count as activity for "unseen". Pure. | 80% |
| `src/lib/stacks.ts` | `listItems`, `stackMembers`, `stackState`, `stackSummary`. Pure. | 80% |
| `src/lib/url.ts` | `isGitHubUrl`: the one allowlist for URLs Prowl opens | 80% |
| `src/lib/login.ts` | `sameLogin` (case-insensitive), `sameSignIn` (login and `createdAt`). Pure. | 80% |
| `src/lib/time/` | Relative time, quiet hours, snooze times, backoff, the cadence policy (`cadence.ts`) | 80% |
| `src/lib/ai/` | Chrome's on-device AI, feature-detected (`builtInAi.ts`), input fitting (`fitInput.ts`). Panel only. | 80% |
| `src/lib/i18n.ts`, `src/lib/sectionLabel.ts`, `public/_locales/` | Typed messages, saved language, English fallback (bundled by the panel only: the worker reads Chrome's catalog or fetches the chosen one), localized counts and dates; built-in section names | 80% |
| `src/background/` | `register.ts` (listeners), `poller.ts`, `publication.ts` (progressive publications), `pollState.ts` (alarms, failures), `fastLane.ts`, `mergeState.ts` (consulted cards, priority hints), `messages.ts`, `notifier.ts`, `badge.ts`, `sync.ts` | 80% |
| `src/sidepanel/` | `App.tsx`, `state/`, `views/`, `components/`, `components/ui/` (design system) | 80% |
| `src/styles/` | `tokens.css`, `tokens.base.css`, `base.css` ([design.md](design.md)) | n/a |
| `src/test/` | The `chrome` fake and panel builders | excluded |
| `tests/fixtures/` | GitHub-shaped builders shared by unit tests and the E2E mock; the pinned GitHub schema; the manifest lock | n/a |
| `tests/e2e/` | Playwright specs, fixtures, `mock-github/` server | n/a |
| `site/` | Astro site for GitHub Pages (base `/prowl/`, no JS); renders `docs/auth.md`, `docs/privacy.md`, `CHANGELOG.md`, `CONTRIBUTING.md` | n/a |

## Data flow of a poll

1. A trigger asks `poll({ reason })` (`poller.ts`); `pollVerdict` decides whether it runs
   ([Poll reasons](contracts.md#poll-reasons-and-cadence)). One poll runs at a time (`prowl:poll`): other
   reasons share it, `inbox`, `change` and team refreshes share one trailing poll after it.
2. No `auth`: both alarms are cleared. Otherwise both are ensured (`scheduleAlarms`) and
   `pollState` gets `inFlight: true`.
3. Teams are discovered first when due or asked (see [Teams](service-worker.md#teams)).
4. `fetchPullRequests` searches each enabled section (`ProwlSearch`), reads missing open PRs by
   id (`ProwlNodes`: merged or closed?), then merge facts (`ProwlMergeState`) in batches. One
   request at a time, as GitHub advises against secondary limits.
5. The poller publishes the list as it goes ([a worked example](service-worker.md#a-poll-step-by-step)):
   after each section while others are still to search, before each merge batch and after the
   last. Each publication keeps the baseline's `fetchedAt`, tells only what no earlier one told
   (`unemitted`), repaints the badge and notifies. Its `pollState` clears `lastError` and
   `nextAllowedAt` (GitHub answered); one that changes nothing on screen stores no snapshot.
6. The final snapshot is stored, dated when the poll started, with `pollState` (and `teams` when
   discovered); ended snoozes and choices for PRs confirmed closed leave `prLocal`.
7. A failure is classified and stored; the next attempt waits ([Poll outcome](contracts.md#poll-outcome)).

## Invariants

- **One GitHub origin.** Every request goes to `env.apiUrl` (or `env.webUrl` for the device flow);
  every URL opened goes through `isGitHubUrl` (`openGitHubUrl` in the panel, the notification
  click in the worker). The manifest asks for nothing that reads pages (see
  [Site access lock](#site-access-lock)).
- **The token never leaves `auth`.** Client errors mask it in GitHub's messages and drop
  `cause`, so nothing fetch threw can leak it.
- **Writes are pinned to the head the user saw.** Merge, auto-merge, enqueue and branch update pass
  the polled `headSha` as `expectedHeadOid`: GitHub refuses when the branch moved, so commits
  nobody looked at are never merged. A review passes it as `commitOID`, which records it on the
  commit the user saw: the one whose changes the full page shows, even after a push. A stack merge pins the
  top's head and checks the lower ones, and the stack's open run up to the top, on GitHub just
  before (`ProwlStackHeads`).
- **No write survives a sign-out.** Every account-dependent worker write runs in
  `withSignedIn(auth, …)` under `prowl:session`: if the stored sign-in is no longer `auth`
  (`sameSignIn`: login and `createdAt`, so signing in again with the same token counts), the write
  is skipped and the poll restarts for the new sign-in or cleans up. Panel loaders publish only
  while `auth.value` is their session, by the same rule.
- **Absence is not closure.** A PR missing from a bounded search keeps its local choices; only a
  PR `ProwlNodes` confirmed merged or closed loses them. Snoozes still expire by date.
- **Merge facts never look better than GitHub said.** Unread or unreadable facts are `unknown`,
  which no local fact (checks, reviews) overrides; a missing permission is false; an unknown
  check requirement is never "optional".
- **Nothing is polled per card.** The expanded detail, review threads, branch rules and AI input
  are read on demand from the panel and never stored.
- **Listeners register synchronously** in `register.ts`; the worker uses no `import()` and no DOM.
  Nothing that matters lives in worker memory: the schedule is the alarms, the rest is storage.
- **Every alarm stops together.** Whatever stops polling (sign-out, a rejected token) clears both
  `poll` and `inbox` (`clearAlarms`); every poll that runs recreates missing ones, since Chrome
  may drop alarms on restart.

## Side panel

- `state/store.ts` holds one signal per storage key; `hydrateStore()` subscribes, reads every key
  once and flips `hydrated` before the first render. The panel never writes a signal: storage
  changes arrive through `onChanged`.
- Hash routes (`state/router.ts`): `#/` list, `#/settings` (its home), `#/settings/<page>`
  (`SETTINGS_PAGES`), `#/onboarding`; signed out is always onboarding. After a route change
  `<main>` takes focus; between settings pages, the page's title or the row it came from.
- Full page (`state/fullPage.ts`): the same document in a tab (`index.html?page`), opened from the
  header or an open card. `state/handover.ts` closes one for the other, on the same pull request.
  From 1100 px wide, `FullPage.css` lays the same components out, the list as one-line rows and the
  open card (`FullPageDetails`) beside it, and `wide` keeps one card open (`toggleExpanded`,
  `useOpenCard`); narrower, it is the panel. `listFolded` and `aboutOpen` say what else shows. There
  are three views: the overview, with the description and discussion
  (`state/discussion.ts`), the actions (`Actions.tsx`, `state/checks.ts`) and the changes (`Changes.tsx`, `state/changes.ts`), read when shown
  and again when the head or base moves; `threadsInDiff` puts each open conversation under its
  line. `lib/diffRows.ts` decides which rows show (white space,
  hidden lines) and where (side by side). `state/parts.ts` reads one commit, or what came since
  one's own review, to show alone: read only, as comments and marks are about all the changes. Comments that wait are in `state/queuedReview.ts`: every review goes through its
  `sendReview`, which takes them along, on the commit they are about.
- Panel state read for one sign-in resets at the next (`onAccountChange`, `state/store.ts`,
  keyed on `sameSignIn`'s login and `createdAt`, the rule loaders check): expanded cards and details (`state/prDetail.ts`), review threads, on-device
  AI. Written review drafts (`state/reviewDrafts.ts`) live in memory only, clear when the login
  changes, and are never stored or sent without a click.
- A card's detail reloads when `detailKey(pr)` changes (activity, check counts, merge facts);
  merge controls read `mergeDetailOf` (`state/loadDetail.ts`), which keeps the previous detail
  while a reload for the same head, base and methods is pending, so a poll neither hides the
  buttons nor closes an open dialog.
- Merging has one model (`components/mergeTarget.ts`: `MergeTarget`, `mergeVerbs`, `mergePlan`,
  `sendMerge`) and one `MergeDialog`, for a lone PR and a stack's ready run alike. "Merge without
  waiting" needs `viewerCanMergeAsAdmin` and a mergeable branch (no bypass merges conflicts), and
  is never offered on a merge-queue branch.
- Unseen: cards 60% visible for 1.5 s send `markSeen`; the worker drops versions superseded since.
- Each section ends with up to two folds (`splitSection`, `views/ListModel.ts`, pure): inactive
  PRs, with no activity on GitHub (`updatedAt`) for `foldInactiveAfterDays` (30 by default, 0 off)
  and not needing the viewer (`needsYouIds`), then snoozed ones; snoozed wins, and a stack folds
  only when all its listed open members do. Tab counts cover the main list. The inactive fold
  is open when the user opened it (`inactiveFolds`, panel session), else when nothing else shows;
  its cards count as on screen only while it is open. The badge and notifications never read it.
- Search (`SearchField` in the header, `views/SearchResults.tsx`): `searchOpen` replaces the header
  and the section by the search screen. Its results are one flat list: what matches in every
  enabled section, folds ignored, then GitHub's results (`state/searchGitHub.ts`, memory only), or GitHub's alone when the text uses its
  qualifiers (`hasQualifier`). `followed: false` marks the cards of PRs in no section.
- `StatusBanner` (`describeStatus`, `StatusBannerModel.ts`, pure) shows at most one banner from
  `pollState`, the snapshot age and token expiry, and never hides the list.
- Settings save at once through `saveSettings(patch | updater, { refresh })`; `refresh` sends one
  `change` poll 800 ms after the last edit. An interval change sends nothing: the worker's
  settings subscription recreates the alarm.
- The toolbar icon and its key (`_execute_action`) open and close the panel by
  `openPanelOnActionClick`: Chrome does it, the worker has no listener for either.

## Auth

The token lives only in `chrome.storage.local` under `auth`. User-facing steps and the token
permissions are in [auth.md](auth.md).

- **PAT**: `validatePat` (`auth/pat.ts`) refuses anything but letters, digits and `_` (nothing odd
  reaches a header), then runs `ProwlViewer` and `GET /user` in parallel. Token type comes from
  the prefix (`ghp_`, `github_pat_`, `gho_`); scopes from `x-oauth-scopes` (empty for
  fine-grained); `expiresAt` from `GitHub-Authentication-Token-Expiration` (null: never; absent:
  unknown). Warnings: classic without `repo`, without `read:org`, any fine-grained token (no
  Checks permission exists for them, so check runs may be missing).
- **Device flow** (`auth/deviceFlow.ts`, `views/DeviceFlow.tsx`), only with a build-time
  `PROWL_GITHUB_CLIENT_ID` (public, no secret). The click first requests the optional
  `github.com` host permission (Chrome only prompts inside the gesture), then requests a code and
  polls for the token, honouring `interval` and `slow_down`. It lives in the panel: closing it
  ends the flow.
- `completeSignIn` (`state/session.ts`) stores `auth` under the session lock, drops another
  login's snapshot and panel state and the stored teams, then sends a `change` poll. `signOut`
  removes the account's keys (see [Storage keys](contracts.md#storage-keys)), sends `signedOut` and gives
  back the `github.com` permission.

## Site access lock

Prowl cannot read or change the pages a user visits: the manifest asks for `sidePanel`,
`storage`, `alarms`, `notifications`, the host `api.github.com` and the optional host
`github.com`, plus the `commands` key. `tests/fixtures/manifestLock.ts` holds that list and the
allowed top-level keys; `tests/unit/siteAccess.test.ts` checks both builds' manifests, the docs
and `src/` (only `chrome.tabs.create`, no page-reading API); `tests/e2e/permissions.spec.ts`
checks the loaded extensions. A deliberate change edits the lock, `docs/privacy.md` and
`docs/decisions.md` together.

## Testing

- Unit: Vitest + happy-dom + the `chrome` fake (`src/test/chrome.ts`), colocated.
- Contract: `tests/unit/githubSchema.test.ts` validates every exported GraphQL operation against
  `tests/fixtures/github-schema.graphql` (`pnpm schema:update`). Deprecated fields fail it. The
  weekly `github-schema.yml` runs it against the live schema and, with `PROWL_PINNED_SCHEMA`,
  compares each selected field's type, passed arguments and enum values with the pinned copy;
  only that fails the run, a merely stale pin writes a step summary.
- E2E: `pnpm e2e` builds `dist/` and `dist-e2e/`; Playwright loads `dist-e2e/`, whose URLs point
  at the mock server on `http://127.0.0.1:4010` (`PROWL_E2E_PORT`). Only `permissions.spec.ts`
  loads `dist/`. Every screen gets an axe check; only `pnpm screenshots` writes
  `docs/screenshots/` (2x).

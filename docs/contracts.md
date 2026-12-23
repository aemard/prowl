# Contracts

What the side panel and the service worker agree on: messages, when a poll may run, what is
stored, and what counts as an event or as someone's turn. The types are in `src/lib/model.ts`.
Start with [architecture.md](architecture.md); this page is for looking things up.

## Messages (`BackgroundRequest`, `src/lib/model.ts`)

The panel sends these with `chrome.runtime.sendMessage`; `messages.ts` accepts them from this
extension only (`sender.id`), validates their shape and answers with nothing once handled, so
`await sendMessage(...)` resolves when the work is done.

| Message | Worker does |
|---|---|
| `{ type: 'poll', reason: 'panel' \| 'user' \| 'change' }` | `poll({ reason })`. A page may not claim the worker's own reasons. |
| `{ type: 'markSeen', prIds, versions }` | Marks each PR seen when its `updatedAt` and `activityKey` still match `versions` (`facts` at most 16 KB), under the session lock |
| `{ type: 'refreshMergeState', prId, headSha }` | Reads one consulted card's merge facts (40-hex `headSha`); see [Merge facts](github-api.md#merge-facts) |
| `{ type: 'mergePriority', prIds }` | Per-document priority hints from cards on screen; never starts a request, expires after a minute |
| `{ type: 'refreshTeams' }` | `poll({ reason: 'user', refreshTeams: true })` |
| `{ type: 'signedOut' }` | `clearSignedOut()`: alarms, `pollState`, badge, notifications, the `notified` and `inbox` session state, seen facts |

## Poll reasons and cadence

`pollVerdict(reason, pollState, snapshot.fetchedAt, interval, now)` (`src/lib/time/cadence.ts`)
is the one cadence policy. Callers never gate a trigger on age or backoff themselves.

| Reason | Who asks | Runs on a list older than | Through backoff / rejected token |
|---|---|---|---|
| `schedule` | the `poll` alarm | 1 min (`SCHEDULE_STALE_MS`): a fast-lane or panel poll just before stands for it | no |
| `startup` | install, browser start | always | no |
| `inbox` | fast lane: a relevant PR thread changed | always (trailing) | no |
| `ci` | fast lane: CI running on the viewer's own listed PR (`ciWatched`) | 110 s (`CI_STALE_MS`) | no |
| `focus` | a Chrome window got focus (verdict first taken from one read of small keys, `snapshotStamp` not the list, no lock: `onChromeFocused`) | the poll interval | no |
| `panel` | the panel opened or became visible (`refreshIfStale`) | 1 min | no |
| `user` | Refresh, shortcut, banner retry, team refresh | always | yes |
| `change` | settings saved, action done, sign-in | always (trailing) | yes |

A rate-limit wait ([Poll outcome](#poll-outcome)) holds every reason, explicit ones included. A
list dated in the future (the clock went back) counts as stale. The trailing poll runs for the
strongest reason asked (explicit, then `inbox`) and reads the latest settings.

## Storage keys

All persistent state is in `chrome.storage.local` under `STORAGE_KEYS`; only `src/lib/storage/`
calls it. Readers of `auth`, `snapshot`, `pollState` and `teams` trust the shape (only Prowl
writes them); everything else is normalized on read.

| Key | Type | Written by | Notes |
|---|---|---|---|
| `settings` | `Settings` | panel (`saveSettings`), sync | Version 4, migrated on read (`SETTINGS_MIGRATIONS`) |
| `auth` | `AuthState` | panel (sign-in / sign-out) | The only place the token lives |
| `snapshot` | `Snapshot` | worker | See [Snapshot](#snapshot) |
| `snapshotStamp` | `SnapshotStamp` | `storage.ts`, with every `snapshot` write and removal | Its login and `fetchedAt` (58 bytes against about 480 KB for 400 PRs): focus and the fast lane judge freshness from it |
| `pollState` | `PollState` | worker | Last attempt, success, error, wait, rate limit, `inFlight`, `mergePending` |
| `prLocal` | `PrLocalState` | both, via `updatePrLocal` | Snooze, mute, seen timestamps and `seenFacts`; never sent anywhere |
| `teams` | `TeamsState` | worker (with the snapshot) | Removed at sign-in and sign-out |
| `panelState` | `PanelState` | panel | Login, selected section, folded groups, the notifications offer dismissed; never synced |
| `quietHeld` | `HeldEvent[]` | worker | Events quiet hours held for the digest; newest 50, a day at most |
| `sync` | `SyncState` | panel, worker | Whether this device mirrors settings, its `deviceId`; device-local |

Other storage: `chrome.storage.session` keys `notified` (event id → URL, newest 300) and `inbox`
(the fast lane's `Last-Modified`, next check, off flag, tagged with `auth.createdAt`);
`chrome.storage.sync` key `settings` (the mirrored copy, at most 8 KB, written only while `sync`
is on). Sign-out removes `auth`, `snapshot`, `pollState`, `teams`, `panelState` and `quietHeld`;
a sign-in as another login removes `snapshot`, `pollState`, `quietHeld` and `panelState`; both
clear `notified` and the notifications on screen (`forgetNotifications`); `settings` and `prLocal` stay (no secrets, no account data beyond PR ids), minus seen facts.

Web Locks (origin-wide, shared by panel and worker; none is reentrant):

| Lock | Serializes |
|---|---|
| `prowl:poll` | Polls (the fast lane's included), consulted-card reads and the fast lane's recording of a 401; its inbox read runs outside |
| `prowl:session` | Sign-in, sign-out and every account-dependent write (`withSignedIn`); GitHub reads stay outside |
| `prowl:storage:<key>` | `updateItem` read-modify-write; skips unchanged values |
| `prowl:badge` | Badge repaints, each reading storage inside the lock |
| `prowl:sync` | Settings sync pushes and pulls (`sync.ts`), so echoes of racing writes cannot loop |

## Snapshot

`Snapshot` (`src/lib/model.ts`) is everything a poll produced. Optional fields read as empty when
absent (older snapshots).

| Field | Meaning |
|---|---|
| `fetchedAt`, `viewer` | When the last complete poll started reading GitHub (a progressive publication keeps its baseline's; the first poll's are dated as that poll), and for whom. A snapshot of another login is never a diff baseline. |
| `pullRequests` | id → `PullRequest`; merged or closed PRs stay one poll, in no section |
| `sections` | section id → ordered PR ids; a PR may be in several; `your_turn` has no entry |
| `sectionCoverage` | Per section: `hasMore`, `partial`, `stale` and per-query cursors and totals |
| `sectionsPending` | Sections not yet searched in a progressive publication |
| `sectionScopes` | Section id → fingerprint of what its search asked for (`sectionScopes(settings)`) |
| `sectionErrors` | Section id → why it could not load (invalid query, refused search, SAML, missing scope) |
| `teamRequests` | PR id → keys (`org/slug`) of the viewer's teams asked to review it |
| `settledChecks` | PR id → last non-pending check state, for PRs whose checks are pending now |
| `ciOutcomes` | PR id → observed CI outcome ordinal (all current PRs, at most 200 absent ones) |
| `mergeStateAt` | PR id → when its merge facts were actually read |
| `mergeStateDue` | PR ids whose merge facts are aged, deferred or unread |
| `mergeUnread` | PR ids whose merge facts no read settled since they joined the list (`unreadMergeFacts`) |
| `mergeLastRead` | PR id → merge facts last read, for PRs a change reset to unknown and no read settled since (`lastReadMergeFacts`) |

## Poll outcome

`pollState` is written with `inFlight: true` and `lastAttemptAt`, at each publication, then with
the outcome (helpers in `src/lib/time/backoff.ts`, failures in `recordPollFailure`,
`pollState.ts`). Every write stores the latest budget the poll read, a failure's included.

| Outcome | `nextAllowedAt` | Other |
|---|---|---|
| success, or a progressive publication | `resetAt` when fewer than 100 points remain (`lowBudgetUntil`), else null | failures 0 (a later failure of the same poll counts from there), `lastError` null, `lastSuccessAt` (success only) |
| `rate_limited` | later of `resetAt` and now + `retryAfterSeconds` | failures + 1 |
| `unauthorized` | null | both alarms cleared: only an explicit poll tries again |
| any other error | now + `interval × 2^failures`, at most 30 min, minus up to 25% jitter; the low budget's `resetAt` if later | failures + 1 |

A rate-limit wait (`rateLimitWaitEnd`) holds every poll and the panel's reads: a stored budget
below 100 until its reset, whatever the last outcome, or the `nextAllowedAt` of a rate limit or a
success. Waits are capped at an hour; a longer one is ignored (the clock went back). A failure
that is no `GitHubError` (a bug) is stored as `server`, details to the console. A stored
`inFlight: true` seen by a skipped poll is stale (the worker stopped mid-poll) and is reset.

## Events

`diffSnapshots(prev, next, viewerLogin)` (`src/lib/diff/diffSnapshots.ts`) returns events oldest
first. Ids are `<pr id>:<type>:<key>`, never the poll time, so a repeated poll yields the same ids
for the notifier to dedupe. `fetchedAt` in `at` is `next`'s, the baseline's for a publication:
the snapshot has no time for these changes, so they take the last complete read before them (a
lower bound) and sort before GitHub-dated events of the same poll.

| Event | When (prev → next) | `actor` | `at` | Id key |
|---|---|---|---|---|
| `ci_failed` | checks become `failure`, or are `failure` on a new head | null | `fetchedAt` | head SHA + CI outcome ordinal |
| `ci_passed` | checks `success` after CI last concluded `failure` (`settledChecks`) | null | `fetchedAt` | head SHA + CI outcome ordinal |
| `approved`, `changes_requested`, `review_new` | a new review id, state approved / changes requested / commented (`review_new` not by a bot) | reviewer | `submittedAt` | review id |
| `comment_new` | `commentCount` grows and `lastHumanComment` is newer | commenter | its `createdAt` | its `createdAt` |
| `ready_to_merge` | `awaitsMerge` turns true (ready, and neither auto-merge nor a queue merges it) | null | `fetchedAt` | head SHA |
| `merged`, `closed` | `open` → merged / closed | `closedBy` | `updatedAt` | head SHA |
| `review_requested` | `whoseTurn` becomes `you` for `review_requested` | null | `updatedAt` | `updatedAt` |
| `your_turn` | `whoseTurn` becomes `you` for any other reason; carries `reason` | null | `fetchedAt` | reason + since |

Rules:

- No events for a null `prev` (first poll after sign-in, including its progressive
  publications) or a `prev` of another account. Events caused by the viewer are dropped; logins
  compare case-insensitively.
- A PR only in `prev` gives nothing (it left the scope). A PR only in `next` gives at most its turn
  event, and only when it *arrived*: GitHub updated it after `prev` (the earlier of
  `prev.fetchedAt`, its poll's start, and the newest `updatedAt` it read, so a fast local clock
  hides nothing) and a section that has it ran with the same `sectionScopes` fingerprint in
  `prev`. A PR that appears because a section, query, filter or limit changed is not news.
- The CI ordinal (`carryCiOutcomes`) increments on each observed failure or recovery and survives
  restarts and scope changes, so a repeated outcome on the same SHA gets a new id without poll
  times. Progressive publications recompute from the poll's baseline, so it never advances twice.
- `ci_passed` compares with the state CI last *concluded* (`carrySettledChecks`): failure →
  pending → success gives one `ci_passed`, success → pending → success none.
- `comment_new` needs a newer latest person's issue comment because `commentCount` also counts
  review comments, which the review events report. Bots' comments (and comment-only reviews) are
  never news, as for whose turn it is; a stored snapshot without `lastHumanComment` compares with
  its `lastComment`.
- Turn events are emitted beside the event that caused them; `filterEvents` shows one of the two
  (see [Notifications](service-worker.md#notifications)).

## Turn reasons

`whoseTurn(pr, viewerLogin, teams)` (`src/lib/turn/whoseTurn.ts`, pure, no GitHub read) returns
`{ owner, reason, since }`. It is the one rule behind the Your turn section, the card's turn chip,
the `turn` badge and the turn events. The first match wins:

| PR | Reason | Owner |
|---|---|---|
| any | `closed`, `draft` | none |
| viewer's own | `ci_failed` (`failingChecksBlock`: a failure under `unstable` is optional and falls through) | you |
| | `changes_requested` (after the last push; a bot's too) | you |
| | `conflicts` | you |
| | `feedback`: a non-bot review or issue comment (`lastHumanComment`) newer than the last push and the viewer's latest reply | you |
| | `in_merge_queue`; ready with auto-merge on: `auto_merge` | none |
| | ready: `ready_to_merge` with write access, else `waiting_on_merge`, since the latest approval or push | you / them |
| | reviewed, `behind`, `viewerCanUpdate`: `update_branch` | you |
| | checks pending: `waiting_on_checks` | them |
| | reviewed, `blocked`, unresolved threads: `unresolved_threads` (a heuristic; the card names the real blocker) | you |
| | any merge fact `unknown` (`mergeFactsKnown`): `merge_unknown` | none |
| | otherwise `waiting_on_reviewers` | them |
| someone else's | review asked of the viewer: `review_requested`, since the request | you |
| | the viewer requested changes and a push followed: `re_review` (found by "Review requested", even when nobody asks again) | you |
| | one of the viewer's teams asked (`snapshot.teamRequests`): `team_review`, since the earliest team request | team |
| | otherwise `waiting_on_author` | them |

"Last push" is the head commit's `committedDate`, so a force-push of an old commit can read as
older than it is. A request's time is its latest `ReviewRequestedEvent` (`reviewRequestedAt`, the
last 20 events); when unknown (an older snapshot, more events) the later of opening and the last
push stands in, flagged `estimated`, and the chip's tooltip says so. GitHub reports `blocked` ahead of `unstable`, and the search reads check counts,
not which checks are required, so an unapproved PR failing only an optional check reads as
`ci_failed` (a known heuristic; the loaded card's readiness line names the real blocker).
`yourTurnIds(snapshot)` lists the PRs of every other section where the owner is `you`, shown in
the list's sort order like every section; the Your turn section is never searched.


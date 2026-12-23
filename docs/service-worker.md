# Service worker

What runs in the background: the fast lane, team discovery, notifications, the badge and settings
sync, then one poll followed from start to end. Start with [architecture.md](architecture.md);
this page is for looking things up.

## Inbox fast lane

The `inbox` alarm (every minute) runs `checkFastLane` (`fastLane.ts`). It first asks the cadence
policy: during a wait or after a rejected token it asks GitHub nothing.

- `checkInbox` (`src/lib/github/notifications.ts`) sends `GET /notifications` with the last
  `Last-Modified` as `If-Modified-Since`, no more often than GitHub's `X-Poll-Interval` (counted
  from the alarm's scheduled time) and only on a list at least a minute old (`inboxDue`: deferred,
  not lost, since the next read asks with the same date). The first check of a session only
  records the date.
- The inbox lists every unread thread, so only a PR thread updated after the previous
  `Last-Modified` counts, and only one the list could show: in a repository of the snapshot
  (`listedRepos`) or for a reason a preset section searches (`author`, `review_requested`,
  `mention`, `assign`). Then it asks for an `inbox` poll.
- Fine-grained tokens cannot read the inbox: a 403 or 404 turns the lane off for that sign-in's
  browser session. A 401 is recorded like a poll's (`recordPollFailure`). A rate limit backs off
  only the lane.
- The 304 relies on the Fetch standard: a hand-set `If-Modified-Since` with `cache: 'no-store'`
  bypasses the HTTP cache, so GitHub's 304 reaches the worker as a 304
  (`tests/e2e/cadence.spec.ts`). That it costs no points is documented, not yet measured live
  ([status.md](status.md)).
- The same alarm asks for a `ci` poll while `ciWatched`: CI *running* (not merely waiting) on one
  of the viewer's own open listed PRs that changed in the last hour. Only their own: CI decides
  the turn only for the author, and an active team would otherwise keep the fastest cadence. The
  alarms run on their own phases, so a scheduled poll skips a list read under a minute before
  (`SCHEDULE_STALE_MS`): with a 2-minute interval the watch only moves a poll earlier.

## Teams

`teams` (`TeamsState`) is `{ login, fetchedAt, teams, error, incomplete? }`. `src/lib/github/teams.ts`:

- `fetchViewerTeams`: `GET /user/teams`, pages of 100 up to `MAX_TEAMS` (200, two pages), each
  team plus its parent (a request to a parent reaches child teams' members). Hitting the bound
  marks membership `incomplete`, which never excludes a PR.
- `teamsDue`: no list, another account's, older than 24 h, or a failed attempt older than 1 h.
- `discoverTeams`: a 403 or 404 for a token without `read:org` becomes `missing_scope` with the fix
  in its message. `unauthorized`, `rate_limited` and `network` stop the poll before any search.

## Notifications

`notifyEvents(events, settings.notifications, prLocal)` (`notifier.ts`) runs at each publication
and never rejects. Only `your_turn`, `review_requested`, `ci_failed` and `changes_requested` are
on by default (`EVENT_DEFAULTS`); settings stored before version 4 keep every event they lack on
(`SETTINGS_MIGRATIONS[3]`), so no existing install loses an event.

1. `filterEvents` (`src/lib/notify/filterEvents.ts`) drops everything when notifications are off,
   then events whose type is off and those of a muted or snoozed PR, then a `your_turn` whose
   reason a kept event of the same PR already tells (`TOLD_BY`). Quiet hours (`isQuietNow`: local
   time, start inclusive, end exclusive, may wrap midnight) hold events in `quietHeld`; the first
   poll after the window shows them as one `digest:<time>` notification, filtered again.
2. Ids already in `notified` are dropped.
3. Up to 3 events per poll get one notification each (id = event id, buttons Open and Snooze
   1 h), counted across its publications (`PollNotices`); the rest of the poll becomes one
   `summary:<time>` notification without buttons, replaced as it grows.
4. Reported ids go to `notified` with their URL (a summary or digest: `<webUrl>/pulls`). A click
   opens that URL only when it is on `env.webUrl`.

## Badge

`computeBadge` (pure) and `updateBadge` (`badge.ts`) derive the badge from `snapshot`, `prLocal`
and `settings` alone, so any context may change those keys. Modes: `turn` (default, the PRs where
it is the viewer's move), `attention` (failing CI, changes requested, conflicts or `awaitsMerge`),
`unseen` (activity newer than `prLocal.seen` or facts different from `seenFacts`) and `off`.
Snoozed PRs and PRs outside every section never count; muted ones do. Text is the count, empty for
0, `99+` above 99. The color is danger (`#c2272d`) when a counted PR has red CI or changes
requested, else accent (`#007a6d`); a unit test keeps both equal to the tokens. It repaints at
each publication, at worker start, and on any change of the three keys (`watchBadge`). A snooze
that ends is noticed at the next poll's prune: no alarm is created for it.

## Settings sync

`sync.ts` (off by default): while `sync.enabled`, `settings` is mirrored to `chrome.storage.sync`
key `settings` and changes from other devices are applied through `mergeSyncedSettings`
(`src/lib/storage/syncedSettings.ts`): normalized, and a copy an older Prowl wrote (its
`version` is lower) keeps this device's values for what was added since (`ADDED_IN`), since that
Prowl dropped them before pushing its copy back. The synced copy also carries the legacy hiding
keys, off, for older Prowl versions, and `writer`, the device id (`sync.deviceId`) that wrote it.
No echo can loop: pushes and pulls run one at a time (Web Lock `prowl:sync`) on what is stored
now, never on an event's value; a device never pulls a copy it wrote itself (its local echo, or a
stale one); a push writes only when the shared copy differs, so a pull that changes nothing
pushes nothing. Turning sync on adopts the shared copy (remote wins: the joining device takes the
profile's settings), unless there is none or it is this device's own earlier copy: then this
device's settings are shared. Concurrent writes from two devices end on Chrome's last write.
`src/test/chromeDevices.ts` replays such races deterministically (`sync.devices.test.ts`).

## A poll, step by step

"Created by me", "Review requested" and "Mentioned" are on; the
baseline (the stored list) is from 10:00. At 10:02 `pollVerdict` lets the alarm's poll run.

1. "Created by me": Alice requested changes on #1, the viewer's PR. Publication 1 shows the two
   other sections' cached cards (`sectionsPending`) and tells `changes_requested` (Alice, at her
   review's time) and `your_turn` (dated 10:00, the last complete read); one is notified.
2. "Review requested": #4 is new, updated after 10:00 and found by a search the baseline ran too,
   so it arrived: `review_requested`. #3 is no longer found but keeps its card. Publication 2
   derives #1's events again; `unemitted` drops them.
3. "Mentioned", the last section, publishes nothing yet. `ProwlNodes` reads #3: Bob merged it. It
   stays in the snapshot, in no section, for the diff.
4. Merge facts: 12 PRs are due, #1 (its review reset them), #4 (never read) and 10 read over 15
   minutes ago. Publication 3 tells `merged` (#3, Bob) and spins batch 1's cards (`mergePending`).
   Publication 4 shows #1 blocked as before (`mergeLastRead`) and #4 read first (`mergeUnread`):
   no news. Batch 2 only confirms cached facts, so publication 5 stores no snapshot.
5. `finishPoll` stores the complete list dated 10:02. Had the worker stopped after publication 3,
   the stored list would still be dated 10:00: the next poll derives the same event ids, and
   `notified` shows none twice.

## Poll invariants

Checked by the property test `src/background/poller.properties.test.ts`
over random GitHub changes between polls (`poller.world.test-support.ts`), network failures and
worker stops at random requests, and restarts:

- a card listed by a stored list never leaves a later one and comes back while GitHub did not
  move it (the pending sections keep their cached cards);
- a change by someone else to a listed PR (merge, close, review, comment, CI conclusion) and a
  review asked are told before the next complete poll ends, and notified; nothing the viewer
  did is told, and no notification id is shown twice, worker restarts included;
- one turn event per PR per poll; at most 3 separate notifications plus one summary per poll;
- no `ready_to_merge` or merge-derived `your_turn` (ready, update, conflicts, conversations)
  beyond the times GitHub's verdict turned ready, so none for facts merely read late;
- a failed poll stores a valid baseline: the last complete `fetchedAt`, `lastSuccessAt` kept,
  the failure counted (from 1 once a publication landed), no rate-limit wait.

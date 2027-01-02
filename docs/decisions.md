# Decisions and assumptions

Why Prowl is the way it is. Read the short list below first; the rest is for looking up a topic.

## The ones that shape everything

- **No server, no telemetry.** Prowl talks to GitHub and to nothing else, so there is nothing to
  trust but the extension itself.
- **It cannot see your pages.** The permissions are locked by tests; adding one is a decision.
- **The worker reads, the panel acts.** Polling and notifications run in the background; what you
  click goes straight to GitHub. Both meet in `chrome.storage.local`.
- **GitHub's word wins.** Prowl never shows a pull request as better than GitHub says, and calls
  what it could not read unknown.
- **Only what you saw gets merged.** Every write names the commit you were looking at.
- **Cards state facts.** Prowl repeats what GitHub states and never guesses whose move it is.
- **Quiet by default.** Notifications start off, then with only what asks something of you.
- **Nothing is hidden silently.** What is set aside is counted, named and one click away.
- **Few dependencies, small bundle.** A new one needs a reason here and must fit the budget.

## How to add one

One entry each, under its topic, oldest first: date — decision — why. When a decision replaces
another, fold the old one into it. What [architecture.md](architecture.md) and its reference pages
state is not repeated here. Ids such as `US-037` name stories of the original build
(`git log --grep US-037`).

## Foundations (2026-10-06)

- 2026-10-06 — Brief sections 3–13 were unreadable to the orchestrator; the stack, design, agents and phases they may have set were reconstructed from the visible sections, as recorded here.
- 2026-10-06 — Name "Prowl" kept: the only extension of that name (afjmhofmjbffpakdiiilmkcdclabhmmb, a 2012 notifier) is delisted (re-checked in US-001), caarlos0/prowl is a terminal tool and onevcat/Prowl a macOS app.
- 2026-10-06 — Commits are authored by the maintainer and committed/signed by Claude, so GitHub shows them verified.
- 2026-10-06 — Preact 10.29 + @preact/signals, not React: ~4 KB runtime fits the panel budget; Preact 11.0 was 6 days old.
- 2026-10-06 — TypeScript 6.0, not 7.0: 7.x drops the JS compiler API that tools (Astro check) still use.
- 2026-10-06 — Plain Vite 8 multi-entry build with a generated manifest, not CRXJS/WXT: fewer dependencies, full control of the MV3 output (WXT re-checked 2026-10-07: its gain is cross-browser, and Firefox has no side panel).
- 2026-10-06 — Vitest + happy-dom with an in-repo `chrome.*` fake, not sinon-chrome: typed, maintained here.
- 2026-10-06 — E2E runs against a local mock GitHub (127.0.0.1:4010) with an `e2e` build mode: deterministic, never needs a real token.
- 2026-10-06 — MIT license; minimum Chrome 116 (`chrome.sidePanel.open` is stable from there).
- 2026-10-06 — github.com only in v1 (no GitHub Enterprise Server): keeps host permissions minimal.
- 2026-10-06 — Polling and notifications run in the worker; user actions run in the panel (immediate feedback), then ask for a poll.
- 2026-10-06 — The OAuth client id is injected at build time (`PROWL_GITHUB_CLIENT_ID`); builds without it hide the device flow and explain PAT sign-in, since only the maintainer can register the OAuth App.
- 2026-10-06 — `github.com` is an optional host permission, requested only when the device flow starts; PAT users never grant it.
- 2026-10-06 — The token is stored unencrypted in `chrome.storage.local` (never `sync`): a key stored next to it adds no protection; the threat model says so.
- 2026-10-06 — Releases: release-please with `release-as: 1.0.0`, a tag-triggered fallback; assets are the zip, an SPDX SBOM (syft) and a build provenance attestation.
- 2026-10-06 — Actions are pinned to commit SHAs (Scorecard "Pinned-Dependencies").
- 2026-10-06 — Dependabot ignores major bumps of TypeScript, Preact and @types/node (@types/node follows .nvmrc); its @playwright/test ignore went away with US-044.
- 2026-10-06 — Ponytail's minimal-code ladder (MIT) is adopted in CLAUDE.md; RTK output compression could not be installed (its downloads are blocked here, re-checked 2026-10-07).
- 2026-10-06 — Ralph ran one fresh-context subagent per iteration (nested sessions are blocked here), Sonnet by default and Opus for GitHub mapping, diff, poller, model and security work; retired 2026-10-31 once all 45 stories passed (git history keeps `prd.json` and `scripts/ralph/`).
- 2026-10-31 — With Ralph retired, its codebase patterns moved to `docs/patterns.md`; story ids (`US-0xx`) left in docs are found with `git log --grep`.

## Settings and storage

- 2026-10-06 — Preset sections are fixed (id = kind, fixed label, toggle only) and normalization re-adds missing ones, so `snapshot.sections` keys stay valid across versions.
- 2026-10-06 — `pollIntervalMinutes` is capped at 60: a larger value is almost certainly corrupt, and polling less than hourly defeats the product.
- 2026-10-06 — Settings migrations are keyed by the version they upgrade from; unversioned data is v1, data from a newer version is normalized best-effort, not discarded.
- 2026-10-06 — `prLocal` operations are pure reducers applied through `updatePrLocal()`, so the notifier and badge use them in memory and one write can combine several.
- 2026-10-06 — Read-modify-write holds a Web Lock, shared by panel and worker (verified in Chromium 141), so a panel snooze cannot be lost to a worker prune.
- 2026-10-06 — `ensureSettings()` is not called on install: every read normalizes, so there is nothing to persist.
- 2026-10-06 — Sign-out keeps `settings` and `prLocal`: no secret in either, and a returning user expects their sections, filters and snoozes.
- 2026-10-06 — The settings screen saves each change at once through `saveSettings` (an updater, never a stale copy), with no Save button; `normalizeSettings` alone repairs values.
- 2026-10-06 — Number fields save only valid whole numbers and revert on blur: clamping while the user types would change what they see.
- 2026-10-06 — New custom sections get `custom-<8 hex>` ids, so a removed id never returns with its old snapshot entry; removal shows Undo, not a confirmation (one query lost, one click back).
- 2026-10-07 — Settings sync keeps no timestamps: Chrome sync keeps the last write, and turning sync on adopts the shared copy (else shares this one); the on/off choice is a local key in Privacy and permissions.
- 2026-10-30 — New settings default to desktop notifications off and repository grouping on; stored choices stay authoritative.
- 2026-11-30 — Settings v3 (review request event, local AI, single-key shortcuts). A synced copy from an older version keeps this device's values for fields added since: an installed older Prowl cannot change, so the newer device protects them.
- 2026-11-30 — Settings sync stamps its copy with a random device id (`writer`) and serializes push/pull on stored values: a device ignores its own copies, so echoes of racing writes cannot loop. Enabling adopts the shared copy (remote wins) unless it is this device's own; then local wins.

## GitHub client and queries

- 2026-10-06 — The client never retries or backs off: the poller owns pacing, and a hidden retry would spend budget it cannot see.
- 2026-10-06 — GraphQL `errors` throw unless `{ partial: true }`: mutations return `data` with a null payload on failure, so lenient-by-default would swallow failed merges.
- 2026-10-06 — A rate-limited answer without `retry-after` or an exhausted budget waits 60 s, per GitHub's secondary-limit guidance.
- 2026-10-06 — Other 4xx map to `validation` (400, 409, 422), 410 to `not_found`, 451 to `forbidden`, so every failure fits the existing `ErrorKind`s.
- 2026-10-06 — Network errors drop the thrown error rather than keep it as `cause`: it can echo request details, and "Could not reach GitHub" is all a person can act on.
- 2026-10-06 — Requests use `cache: 'no-store'`: GitHub sends `max-age=60` on REST GETs, and a stale answer after an action is worse than a request.
- 2026-10-06 — A bare owner in repo filters becomes `user:owner` (`-user:owner`): verified that `user:` matches organizations too.
- 2026-10-06 — Custom queries get a bare `is:pr` prepended: GitHub's AND/OR/NOT apply to words only, qualifiers stay global (verified), and `is:pr is:pr` is accepted.
- 2026-10-06 — A custom query with its own positive scope gets no `repoInclude` (GitHub ORs scopes, widening it); `filterByRepo` is the source of truth, since exclusions that cancel a scope make GitHub search everything.
- 2026-10-06 — `validateCustomQuery` counts 256 characters over search words and 5 uppercase operators, and rejects operators between qualifiers only: all measured against the API's 422s.
- 2026-10-06 — The list leaves team reviewers out: any `Team` field needs `read:org` and fails a `repo`-only query (cli/cli#812).
- 2026-10-06 — Check state comes from `checkRunCountsByState` / `statusContextCountsByState`, not the rollup state, which reports cancelled runs as failures; CANCELLED, STALE, SKIPPED and NEUTRAL are neutral.
- 2026-10-06 — A poll's requests run one at a time (GitHub's advice against secondary limits); searches append `sort:updated-desc` unless the query sorts, so the PRs kept are the latest.
- 2026-10-06 — Only a custom section fails alone (bad query, or validation / not_found / forbidden / graphql); a preset's failure, or unauthorized / rate_limited / network / server, fails the poll, since presets share Prowl's filters. Refined 2026-10-08 (timeouts) and 2026-11-01 (page errors).
- 2026-10-06 — PRs that left every section stay in the snapshot only once merged or closed (the diff sees the final state); still-open ones are dropped, and closed ones are never looked up again.
- 2026-10-06 — `fetchPullRequests` does not query the viewer (the poller takes it from `auth`); invalid label colors fall back to `ededed`.
- 2026-10-08 — Search pages hold 25 PRs and merge facts move to `ProwlMergeState` (10 per request), facts re-read only when changed, unknown or over 15 min old; a timed-out search fails its section. Measured: 50-PR pages hit GitHub's 10 s limit.
- 2026-10-30 — A search's SAML holes become a `sectionErrors` entry (detected by `/SAML/` in partial errors, token masked): the section keeps what loaded, the poller keeps local choices of PRs it could not see.
- 2026-10-30 — Merge-state reads are capped at 20 PRs (two batches) a poll, visible before snoozed, oldest reads first; deferred PRs keep their facts and read date, unchanged snoozed facts last an hour.
- 2026-10-30 — Progressive refresh publishes the search snapshot before merge reads, then after each batch; expanding a card reads only its merge facts (deduped a minute, under the poll lock, account and head checked); on-screen hints prioritize batches and expire after a minute.
- 2026-10-30 — Refresh progress ends when search results are published; `pollState.mergePending` marks the active batch, shown as a per-card badge, not a global spinner.
- 2026-11-01 — GitHub's merge verdict wins: `isReadyToMerge` needs `mergeable` and `clean`, `unstable` or `has_hooks`, plus an approved or absent review requirement (unknown ≠ absent). Facts never cross a head commit (`ProwlMergeState` selects `headRefOid`).
- 2026-11-01 — One loaded-PR cap (default 50, 1–100); only proven incomplete coverage is reported. Partial pages and cached members survive page errors, sections publish independently, local choices stay until a closure is confirmed; auth and quota failures stay global.
- 2026-11-01 — Real merge-check dates with a separate due marker, two batch slots for the oldest facts. Branch rules are read only in expanded details; failed suites page within five pages before a re-run, and an incomplete or changed-head set re-runs nothing.
- 2026-11-08 — `isPollBudgetFailure` (`unauthorized`, `rate_limited`) alone decides what stops a poll; team discovery now throws `rate_limited` too. A failed single-card merge read stays on that card.
- 2026-11-22 — GraphQL contract test validates every exported operation against a pinned public schema, deprecated fields included, and fails on an unexported one: the E2E mock answers anything. `graphql` is a devDependency for it alone (not bundled); the pin changes only through `pnpm schema:update` in a pull request.
- 2026-11-22 — Stacks are feature-detected: when GitHub refuses `stackEntry`, that poll repeats the search without it (`withoutStacks`), so stacks come back on their own; a separate stack query would cost a request every poll.
- 2026-11-22 — REST stays on 2022-11-28 except `merge-async` (2026-03-10, the only version documenting it): no breaking change there touches Prowl's reads. A `merge-async` 409 follows the pending uuid; a 200 is reported as already merged or queued.
- 2026-11-22 — Merge facts survive search changes that cannot move the verdict (kept undated and due while head, base, checks, reviews, conversations and draft are unchanged), and a same-head `UNKNOWN` keeps them: resets dropped ready PRs from the badge on each publication. Refines 2026-11-01.
- 2026-11-23 — A consulted card's merge read keeps carried facts on a same-head `UNKNOWN`, like polls (`settledMergeFacts`).
- 2026-11-23 — The weekly schema run fails only when an operation stops validating, uses a deprecated field, or a selected field's type, arguments or enum values differ from the pin (`PROWL_PINNED_SCHEMA`); a stale pin writes a summary: descriptions change weekly.
- 2026-11-29 — The search reads the last 20 issue comments (`COMMENTS_READ`, same cost: GitHub prices connections, not nodes) and keeps the latest person's as `lastHumanComment`: bot reports after a question hid it. An all-bot window reads as no feedback.
- 2026-11-29 — A partial merge-state batch doubts only the nodes its errors name (`path`): one error reset all ten PRs, and since unread PRs sort first the same batch repeated each poll and dropped its mates from the badge.
- 2026-11-29 — A poll fails when every search failed, whatever the kind (a `server` failure first): it passed when every section was refused, with every section in error, and reset the backoff each time. A query edit is an explicit poll, so it skips that backoff.
- 2026-12-05 — A review request waits since it was asked: `ProwlSearch` reads the last 20 `ReviewRequestedEvent`s per PR (one more connection, still about 2 points a page; `ReviewRequest` has no date). Unknown times fall back on the later of opening and last push, and the tooltip says so.

## Poller, cadence and fast lane

- 2026-10-06 — Backoff is `interval × 2^failures`, capped at 30 min, with up to 25% jitter subtracted so the cap holds.
- 2026-10-06 — A forced poll skips backoff and retries a rejected token, never a rate-limit wait (after `rate_limited`, or under 100 points left): spending an exhausted budget prolongs the lockout.
- 2026-10-06 — Waits over an hour are capped on write and ignored on read: the primary limit resets within the hour, so longer means a bogus `retry-after` or a clock set back.
- 2026-10-06 — `unauthorized` clears the alarms; every poll that runs re-creates them, so a poll after re-authentication resumes the schedule.
- 2026-10-06 — Single-flight is an in-memory promise (one worker instance); a stored `inFlight: true` seen by a skipped poll comes from a dead worker and is reset.
- 2026-10-06 — A poll whose token is no longer stored is dropped before it writes (restarted for a new account); the remaining window closed on 2026-11-01 with a shared session lock.
- 2026-10-06 — While a section failed, pruning keeps local state of absent PRs: they may only be hidden by that section, and a lost mute is worse than a stale entry.
- 2026-10-06 — The worker answers a message only once handled, so an awaited `sendMessage` means the poll is done (the E2E `poll()` helper relies on it).
- 2026-10-06 — Non-`GitHubError` poll failures are stored as `server` and logged, so the panel shows an error, not a spinner stuck on `inFlight`.
- 2026-10-06 — Changing what is fetched makes the panel ask for one poll 800 ms after the last change; a poll in flight keeps the old scope.
- 2026-10-07 — `alarms.create` passes no `persistAcrossSessions` (Chrome 150+): persisting is the default, and every poll re-creates a missing alarm.
- 2026-11-01 — Settings, action and sign-in refreshes share one trailing poll rather than join one that read the old configuration; sign-in/out and each poll write share a short lock with no HTTP inside. Single-card merge reads are strict.
- 2026-11-08 — New installs poll every 2 min (minimum 2; stored intervals kept; 1 min raised to 2): fresher data within budget (default sections: about 120 points/hour).
- 2026-11-21 — A stale list refreshes itself: the panel on a list over a minute old, a focused window past the interval (`windows.onFocusChanged`, no permission): after a night asleep it showed "not updated for days". Rate-limit waits apply; through `pollVerdict` since 2026-11-22.
- 2026-11-22 — One cadence policy, `pollVerdict(reason)`, decides every poll: a rejected token and a backoff hold automatic reasons, only explicit ones skip them, a rate-limit wait holds all; a page may only send `panel`, `user` or `change`. With rules per trigger, the panel's forced poll on open bypassed the backoff.
- 2026-11-22 — Inbox fast lane (2026-11-21): a conditional `/notifications` read each minute (a 304 is free) triggers polls, never replaces them; only PR threads updated since `Last-Modified` and listable count (listed repo or preset reason), on a list a minute old, honouring `X-Poll-Interval`. Prowl never marks notifications read.
- 2026-11-22 — Fast lane failures: a 403/404 turns it off for the sign-in's session, a rate limit backs off only the lane (REST and GraphQL are separate pools), a 401 stops everything like a poll's; its session state is tagged with `auth.createdAt` and cleared at sign-out.
- 2026-11-22 — The CI watch polls at most every 2 min, only while CI runs (not waits) on the viewer's own listed PR that changed in the last hour: any listed PR kept active teams polling each minute, and only the author waits on CI.
- 2026-11-23 — The poll alarm skips a list read under a minute ago (`SCHEDULE_STALE_MS`): fast-lane and panel polls run on their own phase and doubled the cost; a list may age a minute past the interval.
- 2026-11-23 — Panel reads (detail, conversations, AI text) are refused during the poll's rate-limit wait (`readClient`); writes are not held: a person asked, and GitHub refuses what it cannot take.
- 2026-11-29 — Each progressive publication is diffed against the poll's baseline and emits only what no earlier one emitted (`unemitted`); it keeps the baseline's `fetchedAt`. Diffed one after the other, a PR merged out of the first section's search went untold.
- 2026-11-29 — Mid-search, a publication keeps the baseline's PRs no search found yet in their sections, and pending sections keep coverage and error; none before a search succeeded. Cards left the list to come back merged, and notices blinked out.
- 2026-11-29 — A progressive publication clears `lastError` and `nextAllowedAt` together: GitHub answered, and a backoff left without its error read as a rate-limit wait that refused panel reads and, after a worker stopped mid-poll, every poll.
- 2026-11-29 — A snapshot is dated when its poll started, not ended: the arrival cut-off took a later section's newest update and hid a review request made after an earlier section was searched.
- 2026-11-29 — A reason that shared a poll in flight asks again once when that poll skipped: a Refresh during the alarm's poll of a fresh list did nothing.
- 2026-11-29 — A window focus takes the cadence verdict from one storage read before asking for a poll: every focus change took both locks, read six keys, set the language and read two alarms just to skip a fresh list. `poll` decides again under its lock.
- 2026-11-29 — Publications and failed polls store the latest budget the poll read, with its low-budget wait (`lowBudgetUntil`; a failure waits for the later of backoff and reset): a poll that spent the budget below 100 and then failed otherwise set no wait.
- 2026-11-30 — Window focus and the fast lane judge freshness from `snapshotStamp` (login and `fetchedAt`, written and removed with `snapshot` by `storage.ts`), reading the list only when the inbox is due: each focus change read the whole list (about 480 KB at 400 PRs).
- 2026-11-30 — A stored budget below 100 with its reset ahead is a rate-limit wait whatever the last poll did (`rateLimitWaitEnd`): after a failure of another kind, explicit polls and the panel's reads went on spending it, and the banner offered a Retry that could only dig deeper.
- 2026-11-30 — A progressive publication that changes nothing on screen skips its snapshot write; `finishPoll` stores everything, and a worker stopped mid-poll leaves an earlier publication, a baseline polls already handle. With 4 sections of 100 PRs a poll went from 7 writes to 5.

## Diff and notifications

- 2026-10-06 — `comment_new` also needs a newer latest issue comment: `commentCount` includes review comments, which review events already report.
- 2026-10-06 — Event ids are `<pr id>:<type>:<key>` (head SHA, review id or comment time), never the poll time, so a repeated poll dedupes; CI ids gained an outcome count on 2026-11-08.
- 2026-10-06 — `merged` / `closed` with an unknown actor are reported: missing someone else's merge is worse than a note about one's own close.
- 2026-10-06 — CI and ready events are dated `next.fetchedAt` (no completion time); events sort oldest first by `Date.parse`.
- 2026-10-06 — The diff returns nothing when `prev` belongs to another account, so a switch never notifies one account of another's PRs.
- 2026-10-06 — `ci_passed` compares with CI's last settled state (`Snapshot.settledChecks`, carried next to the diff): failure → pending → success was otherwise never reported.
- 2026-10-06 — `sectionErrors` and `settledChecks` are optional snapshot fields (absent = none); section errors live in the snapshot because they describe what it lacks.
- 2026-10-06 — A quiet window with `start === end` is empty, not all day: a misconfigured window should notify, not go silent.
- 2026-10-06 — Reported event ids live in `chrome.storage.session` (newest 300, id → URL): dedupe need only outlive a worker restart, and a click finds its PR there.
- 2026-10-06 — Over 3 events in one poll collapse into one summary, which a click only clears (no single PR, and `sidePanel.open` could lose the gesture).
- 2026-10-06 — The notifier never rejects and runs after the snapshot is stored; the URL allowlist is one `isGitHubUrl` in `src/lib/url.ts`, shared by worker and panel (it replaced a private copy the same day).
- 2026-10-07 — Notification buttons "Open" and "Snooze 1 h" only on single-event notifications (a summary has no one PR); macOS shows none, a click still opens.
- 2026-11-08 — CI event ids are `<pr id>:ci_failed|ci_passed:<head SHA>:<n>` with `n` from `Snapshot.ciOutcomes` (200 departed PRs kept): a re-run failing again on the same commit notifies again, replays still dedupe.
- 2026-11-22 — Quiet hours hold events for one digest at the first poll after the window, refiltered on release (2026-11-21, supersedes discarding: overnight news was lost); held in `local` `quietHeld`, newest 50, under a day old (Chrome closed overnight emptied `session`).
- 2026-11-22 — A PR new to the previous snapshot notifies only if it arrived (updated since and found by a section searched with the same `sectionScopes` fingerprint), and only as `review_requested`: a review asked on a new PR must notify, a changed scope must not burst.
- 2026-11-22 — The legacy hiding settings leave the model (refines the 2026-11-08 migration that forced them off): only `pushSettings` adds them, off, to the synced copy, so an older Prowl on another device cannot revive 20-day hiding; `normalizePrLocal` drops `alwaysShown`.
- 2026-11-23 — Signing in as another login drops `quietHeld` (the digest held one account's events for the next); a token change for the same login keeps it.
- 2026-11-29 — Merge facts a poll reset (`carriedMergeFacts`) need no restoring for the diff: every publication compares with the baseline's copy, so a ready PR read ready again is no news. The badge still counts it out until its read.
- 2026-11-29 — Merge facts never read for a PR (`Snapshot.mergeUnread`) are no news on their first read: PRs ready all along notified once their deferred read came (20 events after a sign-in with 30). An arrival is told once per poll, before or after its read.
- 2026-11-29 — The 3-notification cap counts per poll across its publications (`PollNotices`), the rest going to one summary replaced as it grows: each publication had its own cap, up to about 12 separate notifications a poll.
- 2026-11-30 — `comment_new` follows `lastHumanComment` and a bot's comment-only review is no news: coverage bots notified on every push and took the credit for a person's comment. `lastComment` stays, only for `activityKey` (changing it would mark every seen PR unread once).
- 2026-11-30 — Merge facts a change reset keep their last read (`Snapshot.mergeLastRead`) for the diff: a ready PR stored unknown by a failed poll or the read budget, then read ready, was `ready_to_merge` news. Found by the poll property tests.
- 2026-12-05 — Notifications start with only the events that ask something of the viewer (Review requested, CI fails, Changes requested, Ready to merge); the six others wait under "More events". All of them on taught users to ignore Prowl. Settings stored before version 3 keep every event they had. Since 2026-12-23 the last three are told on the viewer's own pull requests only: a teammate's red CI asks nothing of the viewer.
- 2026-12-05 — After the first list, one inline card offers notifications (Enable / Not now): Enable turns them on with the default events. "Not now" is kept per account in `panelState`, local, not synced: notifications show on each machine, and a new synced field would need a settings version. Not the dropped 2026-11-09 setup note.

## Badge

- 2026-10-06 — Badge `attention` = PRs with failing CI, changes requested, conflicts or ready to merge, red when a counted PR fails CI or has changes requested. Since 2026-12-23 it counts reviews asked of the viewer and only their own PRs' problems (`needsYou`).
- 2026-10-06 — The badge is derived from storage (`snapshot`, `prLocal`, `settings`) and repainted on each change under a lock that reads inside, so an older read never wins; also painted on install and startup, as Chrome drops it on restart.
- 2026-10-06 — Muted PRs still count, snoozed ones do not; no `seen` entry is unseen. Text is `99+` above 99 (Chrome clips at about four characters).
- 2026-10-06 — Badge colors are the light danger/accent token hex values as worker constants (no CSS, no theme there); a unit test catches drift.
- 2026-10-06 — An ended snooze is noticed at the next poll, not by an alarm: the wake-ups cost more than a few stale minutes.

## Panel UI

- 2026-10-06 — Routing: signed out is onboarding; signed in shows it only at `#/onboarding`, unknown hashes mean the list; the route derives from `auth`.
- 2026-10-06 — `hydrateStore()` subscribes before reading and lets a concurrent change win, so a stale `inFlight` cannot stick; `navigate()` sets the hash signal itself.
- 2026-10-06 — `sendToBackground()` swallows `sendMessage` failures: with no receiver the panel can do nothing useful, and the next storage write catches it up.
- 2026-10-06 — The panel opens URLs only through `openGitHubUrl`, comparing origins with `env.webUrl` (a prefix check accepts `github.com.evil.example`).
- 2026-10-06 — "Updated" shows `snapshot.fetchedAt`; relative times are "just now", "N min/h/d ago" (`relative.ts`).
- 2026-10-06 — After a route change `<main>` takes focus and the view's name; in settings the header button reads "Back to pull requests". Until US-011 the account menu only linked the profile and other views were placeholders.
- 2026-10-06 — Neutral scale of 12 steps per theme with semantic aliases; dark tokens are written twice (system and `data-theme`) since `light-dark()` needs Chrome 123; a test keeps both blocks identical.
- 2026-10-06 — WCAG contrast is computed from `tokens.css` by a test that also checks the table in `design.md`.
- 2026-10-06 — Icons are Octicons v19.38.0 paths copied in (MIT), not the package; the license ships in `public/THIRD_PARTY_NOTICES.txt`.
- 2026-10-06 — Menus use `position: fixed` with JS placement (Popover + anchor positioning needs Chrome 125); dialogs build on `<dialog>` + `showModal()` with an explicit Tab trap and focus restore.
- 2026-10-06 — Under reduced motion the spinner turns at half speed (the only progress signal); transitions and shimmer stop.
- 2026-10-06 — Design-system components are imported from their own modules (no barrel) so a view bundles only the CSS it uses; `Avatar` joined when reviewer rows needed it.
- 2026-10-06 — The 128 px icon has 16 px padding (store guideline); 16–48 px icons use the full canvas.
- 2026-10-06 — A card's title is its link ("Title, owner/name#n") and a sibling chevron expands it (`aria-expanded`, facts as `aria-describedby`): one link cannot hold a second control.
- 2026-10-06 — Click-to-expand and Esc-to-collapse are native listeners on the card's `li`: Biome rejects handlers on non-interactive elements, and an overlay would eat tooltips and selection.
- 2026-10-06 — "Unseen" is `updatedAt` newer than `prLocal.seen`; a card is marked seen after 1.5 s at rest on screen, restarted by any scroll.
- 2027-01-01 — No dot for unseen changes on the cards any more: one mark too many beside the activity age and the statuses. What changed stays in the card's description for screen readers, and the optional "Unseen changes" badge keeps counting.
- 2026-12-31 — One search for every section replaces the quick filter of the selected one: a flat list (folded, inactive and hidden PRs included), without the section bar. A match in another tab or behind a fold read as none, and the counts moved while typing.
- 2026-12-31 — The search is a button in the header that opens a screen of its own (a way back, the field on the whole line, results): chosen by the maintainer over a field beside the actions, too narrow, and one in the section bar. No list of filters under the field, which would show at every search what is learned once: one line names two.
- 2026-12-31 — It asks GitHub too, once typing pauses (400 ms, one page of 25, `typedSearchQuery`): merged and closed PRs, and GitHub's own qualifiers (`is:closed`, `author:`), which Prowl does not reimplement; no filter buttons. Without a qualifier saying whose or where, `involves:@me` is added: "fix login" over all of GitHub is noise, and "Search on GitHub" is one link away. Loaded matches show at once and stay first.
- 2026-12-31 — Loaded PRs match on words of the title, repository, number, author and labels, a pasted PR link and a whole branch name. One Prowl does not follow is never "new", and its menu offers no hiding or muting.
- 2026-10-06 — Search text and tab survive Settings, not a reload; a failed section shows a warning and a notice.
- 2026-10-06 — The list is not virtualized: at most 100 small cards per section render in a few ms.
- 2026-10-06 — A detail is refetched when `detailKey(pr)` changes (updatedAt, check counts, merge facts; head and base since 2026-11-01): a finished check does not always bump `updatedAt`.
- 2026-10-06 — "Blocked: N approvals required" needs `requiredApprovingReviewCount`, unverified for non-admin tokens; without it the panel says "review required", or "Blocked by the base branch's rules".
- 2026-10-06 — Failing checks that are not required do not block (as GitHub's `UNSTABLE`); without the detail, failures block unless the state is `unstable`.
- 2026-10-06 — The detail pages at most 5 × 100 check contexts, then links "N more checks on GitHub"; off-origin check links are plain text; passed and skipped checks fold.
- 2026-10-06 — The detail has no headings (groups are `aria-labelledby` lists), so expanding a card never breaks the outline.
- 2026-10-06 — Overflowing tabs scroll sideways with an edge fade and chevron, not a scrollbar or wrapping.
- 2026-12-31 — A card is hidden until tomorrow 09:00, local time, and nothing else (replaces four snooze presets, 2026-10-06): "Snooze" did not say what happens, and four lines of it filled the menu. The code and storage still say `snooze`. The notification keeps its one-hour button.
- 2026-12-31 — The ⋯ menu holds only what the card does nowhere else: copy link, copy branch name (never the name itself, which can be long), hide, and mute while notifications are on. Open in GitHub went (the title does it), so did Convert to draft (rare, one click with no confirmation; GitHub's page has it).
- 2026-10-06 — Row actions sit in one "More actions" menu per card; j/k move focus between expand buttons without a roving tabindex.
- 2026-10-06 — The E2E 150 ms render budget takes the best of three opens: one-off runner pauses should not fail the build.
- 2026-10-06 — The E2E fixture relaunches Chrome (fresh profile, twice at most) when the worker does not appear within 8 s, rather than retrying tests or raising timeouts that would hide real failures.
- 2026-10-06 — The test notification is created by the panel (`test:<ms>` id, no worker code), ignores toggles and quiet hours, and is disabled while notifications are off.
- 2026-10-06 — The quiet-hours note appears only for an empty or midnight-crossing window (inputs show the locale's format); times use `toLocaleTimeString`.
- 2026-10-06 — Settings' cost estimate is `sections × ceil((1 + 7 × perSection) / 100) × 60 / interval` points an hour, "about" since it omits `ProwlNodes`.
- 2026-10-06 — About links open GitHub pages only, so Privacy points at `docs/privacy.md` in the repository.
- 2026-10-06 — The Dialog's `<header>`/`<footer>` are `<div>`s (axe reads them as nested landmarks); `Dialog` owns its Esc so a dialog inside a card does not fold it.
- 2026-10-06 — Status banner: one at most, by priority in `describeStatus` (rejected token, rate limit, offline, errors, stale), inside `<main>`, never hiding the list; it reads only stored poll state.
- 2026-10-06 — "Retrying in N min" rounds `nextAllowedAt` up; a rate limit offers no Retry while it lasts (the poller refuses it); the sign-out confirmation is one `SignOutDialog`, shared with Settings.
- 2026-10-06 — Stale banner: list older than max(10 min, 5 intervals), no poll in flight, a `pollState` present; a low-budget pause reads like a rate limit. The ticking age line stays out of the live region.
- 2026-10-07 — Brand mark: a white cat peeking from a mint circle, traced into one 12 KB SVG shown as `<img>`; it replaced the cat's-eye mark of 2026-10-06.
- 2026-10-07 — Calmer design: 12/11/10 px type, 24/28 px controls (WCAG 2.2 target minimum), 16 px avatars; neutrals in the logo ink's hue, accent the logo's mint (teal 182°), built in OKLCH.
- 2026-10-07 — Text on accent fills uses `--color-fg-on-accent` (the dark accent is a light mint); the contrast test checks it.
- 2026-10-07 — Section bar (US-033): up to five tabs, else four plus "More" (a menu button after the tablist, sections as `menuitemradio`); in the DOM right after the filter; short names that are the accessible names with counts; `position: fixed` with `--app-inset-bottom`.
- 2026-10-07 — Repository grouping (US-036) is its own setting: groups sit where their first PR sorts, each an `h2` fold button and a named `ul`; folds are per section and repository for the panel session; folded groups render no cards; snoozed lists stay flat.
- 2026-10-07 — `j` / `k` from a repository header go to the nearest card after or before it, by document position.
- 2026-12-24 — The panel's key is on the toolbar icon's own command (`_execute_action`, Alt+P, ⌘⇧P on Mac). A command of Prowl's own (`open-panel`, 2026-10-07) stood beside the one Chrome lists for every extension: two entries for one thing. Tried in Chromium: with `openPanelOnActionClick` it opens the panel, and closes it. A key the user had chosen for the old command must be chosen again. Alt+P replaces Ctrl+Shift+P, which Chrome keeps for its print dialog: tried in Chromium, it never gives it to an extension, nor Alt+Shift+P.
- 2027-01-02 — The full page never puts another pull request in place of the one being read: one that leaves the list, or that no section has (a search result, read by id with `ProwlPullRequest`), stays open as a `KeptCard` labelled "Open, not in this list" until another is chosen. It took the list's first card before, and an approval could go to the wrong one. Choosing a section still opens its first card.
- 2027-01-02 — Text not sent is not lost: a push gives back the box on its line, or the text with a Copy button when the line is gone; going between the panel and the page leaves open the one that holds text (two documents cannot pass it, and it is never stored); Chrome asks before the page's tab closes.
- 2027-01-02 — The full page takes the rest of what review extensions are used for. **Side by side**, off at first and remembered on the device: left out on 2027-01-01 for its width, but the file column and the list now fold or shrink, and the choice is the reader's. Same rows in the DOM, placed on a grid, so keys, comments and screen readers do not change. **One commit**, or **since your last review** (`compare` from the commit of `viewerLatestReview`; after a force push GitHub compares from the common ancestor): read only, as line numbers, marks and comments are about all the changes. Also: added, removed and renamed marks, every file open or folded, copy a path, a file on GitHub, a column to widen, `n` `p` between conversations. Still out: file type icons and reactions (decoration), links on imports (Prowl would have to resolve modules), taking in a suggestion (no public API), logs (another host).
- 2027-01-02 — The full page is laid out like the panel: sections at the bottom, under the list. Its ornament is the cat after a ball of yarn, faint, in place of the rooftops: it runs for 4 s when the page opens, then stays still. 63 KB, as an AVIF with one key picture; a WebP was four times that.
- 2027-01-01 — The full page is for reading one pull request, so the rest waits to be asked for: one-line rows for the list (main status, title, number), no column of facts but a **Details** button (closed at first, then as left), and the list folds while reading the changes. Marked **Beta**, with a link to give feedback. The panel and the page replace each other on the same pull request (`state/handover.ts`): an id in `panelState`, read once, as they are two documents that nothing can move between. Its only ornament was rooftops in the header, faint (the cat and its yarn since 2027-01-02); a rendered house with the cat on it was tried and refused: too much for a work tool, and no room for 20 checks. Panel startup JS goes from 60 to 62 KB for the row and the hand-over.
- 2027-01-01 — The full page takes from popular extensions what helps a review: files by folder with a filter (Octotree, Gitako), `j` `k` `x`, headers that stay, viewed files stepping back, white space hidden (Refined GitHub). White space is compared here, as GitHub's API has no such diff, and the choice only shows when it changes something. Lines around a change come from `contents`, 30 at a time; GitHub refuses comments there, so they have no button. Lock files and minified code arrive folded, by name. Words changed in a line are underlined in the line's color (a stronger background would fail contrast under colored code), found by the beginning and end two lines share. Bots' messages are folded; an error goes to its line; a suggestion is GitHub's own block, to send as a comment (taking one in has no public API). Side-by-side stays out: half the width per side wraps most lines on a laptop. **Actions** keeps GitHub's name and groups checks by workflow, with steps, times and annotations; no logs, which GitHub serves from another host. Not taken: file type icons, links on imports, visible spaces, reactions: decoration or noise here.
- 2027-01-01 — The full page is enough for a whole review. **Overview**: description and discussion, from GitHub's `bodyHTML`. The CSP (`trusted-types 'none'`) rules out every HTML parser of the browser, so `GitHubHtml` reads the tags itself and builds only allowlisted elements, without attributes, links to GitHub only; images are links (Prowl contacts no other host). **Changes**: takes the list's room, unified diff, open conversations under their lines. Code is colored by a 40-line tokenizer (`lib/highlight.ts`), line by line: a highlighter is a dependency larger than the panel. A comment on a line is published at once (REST), or waits in memory and goes out with the verdict in one `addPullRequestReview`: nothing stays pending on GitHub, and Chrome asks before the tab closes on it. Viewed marks are GitHub's own. Left out: side-by-side, commit by commit, suggestions as buttons; more than 1000 files. The side panel stays without a diff: too narrow.
- 2027-01-01 — A full page beside the panel, for a longer look: the panel's own document in a tab, in three columns (sections, list, open pull request). No second app: the open card's details are only placed in the right column by CSS, so actions, shortcuts and fixes are shared. It follows the window's width, adds no permission, and always opens a new tab (going back to an open one needs more of `chrome.tabs` than `privacy.md` promises).
- 2026-12-24 — What changes page is a link (`IconLink`, `ButtonLink`, `GitHubLink`), what acts is a button; since 2026-12-31 a menu item that leads somewhere is a link too.
- 2026-11-01 — Written reviews and comments are kept per PR and kind for the panel session; a failed send stays open with an inline error and focus on the field (the toast is behind the modal). Cards link to GitHub's changed files.
- 2026-11-01 — Local, account-scoped section and folds are restored, never the search; stable observed facts beside seen timestamps make CI-only changes new without flicker.
- 2026-11-03 — The panel's mint/blue gradients and fixed background (PR #38) are removed: the solid `--color-bg` stays consistent across languages and full-page captures.
- 2026-11-08 — Nothing is hidden silently: every loaded PR in scope shows, and snoozed ones sit in one collapsed "Snoozed (N)". Drafts, bots and quiet PRs used to hide behind "Show N hidden", which blurred coverage. Since 2026-12-05 inactive ones fold too, counted.
- 2026-11-08 — New users get Created by me and Review requested on, the rest off; stored switches win.
- 2026-11-09 — No setup at all: sign-in opens the list (a wizard, then a first-run note, were both found off and dropped; three reviewers agreed defaults are clearer).
- 2026-11-09 — Simpler UI: Team reviews is chosen only under its Settings → Sections switch; routine merge-fact narration goes, independent blockers show without headings, maintenance joins the action row, a single merge method is named without a select.
- 2026-11-09 — Sign-in reads "See your pull requests here": primary "Continue with GitHub", token form and help on request, no hero or About.
- 2026-11-21 — One chip per fact; the branch-chain "On #12" chip is removed.
- 2026-11-21 — Status chips follow shared rules: no CI chip without checks, no "Review required" on drafts, "Ready to merge" replaces "Approved", conflicts win over ready. Labels are outlined pills with a color dot, so their text never depends on a user's color.
- 2026-11-22 — Product terms used everywhere: "GitHub stacks"/"stack", "merge queue", "on-device AI", "fast updates".
- 2026-11-22 — Single-key shortcuts can be turned off (Settings → Keyboard shortcuts, default on), per WCAG 2.1.4; `s` gets Undo since one stray key snoozes.
- 2026-11-23 — The glass overrides are folded into each component stylesheet as base rules; their radii, insets and durations are tokens, which `tokens.test.ts` enforces. Rendering unchanged.
- 2026-11-23 — `GitHubLink` renders an off-`env.webUrl` URL as plain text: an `<a>` without `href` looked like a link but was skipped by Tab.
- 2026-11-30 — The refresh announcement counts the cards the list shows (`listedPullRequests`, unsnoozed), not `snapshot.pullRequests`, which also holds PRs merged or closed since the last poll and counts a PR once whatever its sections. Badge and cadence share the helper.
- 2026-12-05 — Pull requests with no activity for 30 days fold (Settings → Display: off, 14, 30, 60 or 90; `foldInactiveAfterDays`). The older silent hiding blurred what Prowl covers, so this fold is counted, named and in place; any push, comment or review unfolds; one that needs the viewer never folds, so the badge never counts one out of sight; snooze wins over it; a stack folds only as a whole.
- 2026-12-23 — Card size (Settings → Display: Comfortable, the default, or Compact). Compact is CSS alone (`data-density` on the page, `PullRequestCardCompact.css`): two lines per collapsed card, chips never cut, an open card in full, the same description for screen readers. Three redesigned lists were mocked up and turned down: the cards stay.
- 2026-12-05 — Banner bodies say what to do and which list is shown ("Showing the list updated 5 min ago."), never the title again; a poll error is worded by kind and HTTP status (`pollState.lastError.status`), GitHub's raw message ("Server Error") only in the line's tooltip.
- 2026-12-05 — Card rows degrade by dropping whole parts, never to stubs: "by alice" goes first, then "Opened …" (they wrap onto a hidden line), and a label that would keep under 4em joins "+N" (measured with a `ResizeObserver`). The avatar, tooltips and description still name them.
- 2026-12-22 — Settings is a one-screen home (each row says what is set now) and one short page per topic, not one long scroll: Sections, Repositories, Notifications and badge, Display, Keyboard shortcuts, Refresh, On-device AI, Account, Privacy and permissions. Pages are hash routes, so Chrome's Back works; Escape and the back arrow never leave the closed page behind it.
- 2026-12-22 — Cards keep the released look: the author's avatar on every card, filled chips on their own row, then labels and counts. "Opened …" sits beside the repository, so a card with no label or comment is a row shorter; in a stack, whose header names the repository, the cards leave it out.
- 2026-12-22 — A problem also shows as a small mark in the header: the banner that explains it scrolls away with the list.
- 2026-12-22 — The unseen dot says what changed since you last looked ("alice approved, CI failed") in its tooltip and the card's description. As a line on the card it repeated the chips under it (removed 2026-12-23). It compares the card with the facts already kept for the unseen dot (`prLocal.seenFacts`), so it costs no request and no new storage; bots' comments and your own acts are left out, as in notifications.
- 2026-12-22 — The header and section bar are opaque. Translucent, the titles scrolling under them showed through their text.
- 2026-12-22 — A review conversation shows Reply, not an open text box: with four of them the boxes hid the comments.
- 2026-12-23 — An open card says each fact once, actions first. The blocker list keeps only what the chips, checks, reviewers and conversations do not say (`MergeLine.onCard`); the merge dialog, which covers the card, still lists them all.

## Actions and merging

- 2026-10-06 — Approve is one click, no confirmation and no Undo (a reviewer cannot withdraw an approval); disabled while it runs.
- 2026-10-06 — Request changes and Comment share one `Dialog` with a required message; "Comment" is `addComment`, not a `COMMENT` review, so it does not make the viewer a reviewer.
- 2026-10-06 — Approve and Request changes are hidden on one's own PR (case-insensitive) and on closed PRs; drafts stay reviewable; other refusals show GitHub's message.
- 2026-10-06 — The Actions row sits right after Merge in the card, so buttons do not jump when details load; actions read `pendingActions` to disable themselves.
- 2026-10-06 — Merge follows `viewerCanMerge` (repository WRITE+), not `viewerCanUpdate`, which an author without write access also has; hidden on drafts.
- 2026-10-06 — The merge dialog starts on `viewerDefaultMergeMethod`; a refused merge asks for a poll (a moved head or new conflicts are the usual causes).
- 2026-10-06 — Re-run targets suites concluded FAILURE, TIMED_OUT or STARTUP_FAILURE and needs write access; cancelled and skipped runs were stopped on purpose.
- 2026-10-07 — Auto-merge is offered next to Merge while not ready and allowed; "Update branch" only when `behind` with `viewerCanUpdate`; every mutation pins `expectedHeadOid`.
- 2026-11-08 — Merge is offered only when it can succeed: ready, or an admin bypass (`viewerCanMergeAsAdmin`); otherwise auto-merge or nothing; unknown readiness waits for fresh facts.
- 2026-11-21 — The commit title starts on GitHub's own default for the method (repository title settings, single-commit headline, "(#N)"); an untouched title is not sent.
- 2026-11-22 — Merge queues (2026-11-21): a queue branch offers "Add to merge queue" when ready (`ProwlEnqueue`, head-pinned, confirmed), "Merge when ready" (auto-merge) when not, then position, estimate and "Remove". No direct merge, no admin bypass; controls wait for the detail.
- 2026-11-22 — A failed merge, queue or stack merge stays in its dialog with GitHub's reason (`role="alert"`), and a dialog cannot close while sending.
- 2026-11-23 — One merge model and dialog (`MergeTarget`, `mergeVerbs`, `mergePlan`, `sendMerge`, `MergeDialog`, `MergeButton`); controls keep the previous detail while a same-head reload is pending, Cancel forgets choices, every refusal asks for a refresh.
- 2026-11-23 — "Merge without waiting" is not offered on conflicts: an admin bypass skips branch rules, not conflicts.
- 2026-11-29 — A stack merge reads every listed head (`ProwlStackHeads`, 1 point) just before the PUT and refuses on a mismatch: `merge-async` pins only the top, so a push to a lower member after the last poll merged unseen. Residual: a push between that read and the PUT.
- 2026-11-29 — A stack merge dialog closes once GitHub accepted the request (`merge-async` pending): Prowl follows it in the background and toasts the outcome; before acceptance it still cannot close and refusals stay in it.
- 2026-11-29 — `ProwlStackHeads` also reads the top's stack entries (still 1 point): the merge is refused unless the open pull requests at or below the top are exactly the confirmed run, in order, since `merge-async` merges them all. A stack GitHub cannot list in full (over 100) is refused.
- 2026-11-29 — Panel actions and loaders tell sign-ins apart by login and `auth.createdAt` (`sameSignIn`), not by object identity: any rewrite of `auth` for the same account dropped an action's toast and its follow-up poll.
- 2026-11-29 — Worker writes (`withSignedIn`) and consulted-card reads use `sameSignIn` too, not the token: a sign-in again with the same token (new scopes) let a poll in flight store its old teams over the cleared ones. One rule for one session.
- 2026-11-29 — A sign-in as another login forgets what the previous one was notified (`notified`, shown notifications, held digest) as sign-out does (`forgetNotifications`): its notifications stayed on screen, still opening its pull requests.
- 2026-11-30 — "Re-run failed" shows for `checks.rerunnable` (failed, timed-out, never-started check runs), not `failed`: failed statuses and ACTION_REQUIRED runs offered a re-run that could only refuse. The re-run is pinned to the head the card showed, like Update branch.

## What needs the viewer, and stacks

- 2026-12-23 — "Your turn" (a section, chips, a badge mode, a notification and a `t` key over one `whoseTurn` engine) left before its first release. It guessed from dates and comments whose move it was: a colleague's "Thanks, LGTM" read as feedback to answer, updating the branch as answering a review. The number on the icon was worth keeping, so `needsYou` counts only what GitHub states, and Ready to merge notifies by default. The feature is parked on the `claude/your-turn` branch.
- 2026-11-21 — A GitHub stack (`stackEntry`) is one list item holding its members' full cards; "Merge K of N" uses `merge-async` on the top of the ready run (GraphQL refuses stacked PRs); titled by its bottom PR.
- 2026-11-22 — Bots are recognized by `author { __typename }` (supersedes login matching): a bot's COMMENTED review or comment is not news, its requested changes are. Elsewhere `Actor.isBot` is `Bot` or a `[bot]` login (US-035).
- 2026-11-22 — A queued PR needs nobody (the free `isInMergeQueue` scalar): no ready news, no attention count. The merge rule lives in `mergeEligibility.ts`.
- 2026-11-22 — The badge follows GitHub's `unstable` verdict: non-required failures are not red (`failingChecksBlock`); `ci_failed` still notifies.
- 2026-11-22 — Stack counts and Merge use every member Prowl knows from all sections; its members are its open PRs, and the ready run starts at the lowest open position (20 entries read; longer falls back to 1); merged members show as plain cards.
- 2026-11-22 — A stacked PR merges only through its stack ("Merge up to here"); the stack dialog decides queue or direct merge and methods from the top's detail, and refuses once when a lower head changed.
- 2026-11-29 — One `mergeFactsKnown` (all three facts) decides offers, readiness and re-reads; `mergeabilityPending` leaves out the review decision on purpose: GitHub computes only mergeability later, so an unreadable decision stands as unknown instead of keeping an older one.
- 2026-12-05 — One glossary for PR states (`docs/design.md`): facts in GitHub's words ("Review required"). A stack's legend counts facts.
- 2026-12-05 — A card's chips take the merge-queue state of its detail when read since the poll (`withDetailFacts`): a PR queued after the poll said "Ready to merge" collapsed and "In the merge queue" expanded. The badge follows at the next poll.

## Teams

- 2026-10-07 — Discovery uses REST `GET /user/teams` (every organization; GraphQL needs `read:org`), plus each team's parent (2026-10-08); the device flow and token link ask `repo read:org` (supersedes `repo` only, 2026-10-06), and a token without `read:org` is warned, not refused.
- 2026-10-07 — Discovery runs in the poll when due (none, over 24 h, failed over 1 h ago, or asked); a 403/404 is `missing_scope` or its kind and fails only the team section; the list is written with the snapshot.
- 2026-12-23 — "Review requested" also finds PRs to review again: GitHub drops a reviewer from the requested ones once they answer, so after "Request changes" a push would bring nothing back. One more search per poll; the PR stays away until its head is no longer the commit reviewed. Commit dates missed work committed before the review and pushed after it.
- 2026-12-23 — What was seen of a PR that left every search is forgotten 30 days after its last update; mutes and snoozes stay.
- 2026-10-07 — "Review requested" searches direct requests only (`user-review-requested:@me`); team requests are their own preset, inheriting the old section's state.
- 2026-11-09 — Team reviews is one `team-review-requested-user:@me` search, filtered by discovered membership (parents included) and `unfollowedTeams`, discovery bounded with an `incomplete` mark.
- 2026-11-29 — A section's cached members kept after a failed or cut search (`preserve`) keep their `teamRequests`: after a team search timed out they lost the team chip and read as waiting on the author.

## Auth and privacy

- 2026-10-06 — Fine-grained tokens are accepted but flagged: they have no Checks permission, so CI "can be missing" (from GitHub's docs, unverified live); classic with `repo` is recommended.
- 2026-10-06 — Token creation links pre-select write scopes (approve, merge, re-run need them); the form stays editable.
- 2026-10-06 — A classic token without `repo` still signs in with a warning (public repos work); unclassifiable tokens are warned only when `x-oauth-scopes` says so.
- 2026-10-06 — Sign-in validates with `viewer` and `GET /user` in parallel; `client.restResponse` returns headers without widening `rest`.
- 2026-10-06 — The device flow runs in the panel (needs the click and shows the code; a dead panel only costs a restart); `permissions.request` is the click handler's first call.
- 2026-10-06 — The verification page opens once the code shows; a 404 from `/login/device/code` is read as an unknown client (unverified live); one failed request ends the flow; `expiresAt` is also checked locally.
- 2026-10-06 — Sign-out does not revoke an OAuth token (needs the client secret); `auth.md` explains how to revoke it.
- 2026-10-06 — The device-flow button reads "Continue with GitHub" (primary); `completeSignIn` serves PAT and device sign-ins and shows the warning toast.
- 2026-10-07 — Manifest lock (US-032): exact permission lists and a key allowlist in `tests/fixtures/manifestLock.ts`, checked by unit and E2E tests on the e2e and production builds; docs must name every permission and host it allows.
- 2026-10-07 — Install prompt wording is Chromium's own ("Read and change your data on api.github.com"), dated; "no access to your tabs" stays, and `privacy.md` notes that a host permission exposes that host's tab titles and URLs.
- 2026-10-07 — "Privacy and permissions" lists what `chrome.permissions.getAll()` reports, live; an unknown permission shows by its name.
- 2026-10-08 — `fast-check` fuzzes token masking, `normalizeSettings` (idempotent) and `isGitHubUrl` against look-alike hosts (also Scorecard's Fuzzing check).
- 2026-10-30 — CSP enforces Trusted Types (`trusted-types 'none'`): nothing writes HTML or script from strings.
- 2026-10-30 — Token expiry comes from `GitHub-Authentication-Token-Expiration` on sign-in's `GET /user`; a week ahead the banner offers a new token.
- 2026-11-02 — Native permission tests validate Chrome's added `current_locale` as a locale, then apply the unchanged lock.

## Internationalization and on-device AI

- 2026-11-02 — Localized with Chrome's `_locales` (en, ja, zh_CN, zh_TW, fr, de, es), language in Settings (default Chrome's, English fallback), worker text too; built-in names translate at display time; no remote service.
- 2026-11-21 — On-device AI is Chrome's Gemini Nano only (keeps "no server but GitHub"): off by default, feature-detected, loaded with the details chunk, reads PR text on demand (`ProwlPullRequestText`), answers only on a click; no review drafts. Models write en/es/ja/de/fr; other languages go through the Translator.
- 2026-11-22 — AI inputs are fitted with `measureInputUsage` / `inputQuota`, dropping the oldest comments first; the Summarizer gets an untrusted-data `sharedContext`; summaries are keyed by `updatedAt`.
- 2026-11-22 — `modelFor` picks the model per task; the session (and Translator, 2026-11-23) is created inside the click; answers publish only for the asking account and request; `localAi` stays synced.
- 2026-11-23 — An AI answer is stored per PR and task with what it was asked for, shown while head, failing count and runs match.
- 2026-11-23 — Unit tests fail any fetch they did not stub (`tests/unit/setup.ts`): a real happy-dom request to GitHub was being aborted every run.
- 2026-11-29 — The Prompt API input is fenced by a per-session random marker (`<DATA-hex>` … `</DATA-hex>`) named in the system prompt, not a `---` the pull request text could repeat. Containment is unchanged: the answer is plain text and feeds nothing.
- 2026-11-29 — The Summarizer input stays unfenced: the API takes it as its own argument apart from `sharedContext`, so there is no prompt after it to escape into, and a summarization-tuned model would treat tags as text to summarize. Same containment: plain text that feeds nothing.
- 2026-11-29 — A snooze's end is one `Intl.DateTimeFormat` with weekday and time, not a weekday and a time joined by a space: locales order and punctuate them their own way (`09:00 (木)`, `Do., 09:00`).
- 2026-11-30 — A packaged catalog that could not be read is read again at the next `setLanguage`: the worker kept returning the settled failed attempt, so it spoke Chrome's language until it restarted.

## Review conversations

- 2026-11-22 — Conversations are read in pages of 100 up to 5 (resolved ones count), keyed by `updatedAt`, cleared on account change; reply and resolve errors show under their thread.
- 2026-11-23 — Conversations are keyed to the `updatedAt` GitHub answered with, so the next poll does not re-read them; long threads show their opening comment.

## Website

- 2026-10-06 — The site is an Astro workspace package importing tokens, logo and screenshots by path (one copy each); inline CSS, no JS, system theme only.
- 2026-10-06 — Biome only parses `.astro` frontmatter, so unused-import rules are off for `site/**/*.astro` only.
- 2026-10-06 — `auth.md` and `privacy.md` are the single source of the site's pages; `/install/` is hand-written; Markdown pages turn off Shiki and `compressHTML`.
- 2026-10-06 — Lighthouse runs against `site/dist` on a static server mimicking Pages (base `/prowl/`); the gate is 95.
- 2026-10-06 — Install points at `releases/latest` with "Load unpacked" steps (no store listing in v1); the Lighthouse CI step runs after E2E for its Chromium; security reports go through an issue without details until a private channel exists.
- 2026-10-06 — Privacy policy statements were checked against hosts, storage keys, sign-out and permissions in code.
- 2026-10-07 — Screenshots are captured at 2x only with `PROWL_SCREENSHOTS=1` and shown at 400 × 760 CSS px everywhere.
- 2026-10-07 — `auth.astro` renders `auth.md` via `compiledContent()` and maps its images to optimized WebP; a new screenshot needs an import.

## Tooling, CI and releases

- 2026-10-07 — Context7 / package-type audit (US-030): deprecated Preact JSX aliases replaced, Vite's `rolldownOptions` used, notification calls and Chrome APIs confirmed for Chrome 116; only lockfile transitive updates.
- 2026-10-07 — Node 24 (`.nvmrc`, `engines`, `@types/node` ^24); move all three to 26 together after its LTS.
- 2026-10-07 — pnpm 12.10.1 with its `minimumReleaseAge` kept (the lockfile was regenerated instead); Dependabot npm `cooldown: 2` days.
- 2026-10-07 — `allowBuilds: { esbuild: false }`: its install script only verifies the optional binary; a new install script fails `pnpm install` until decided.
- 2026-10-07 — Vitest `pool: 'vmThreads'`: about 3× faster with identical coverage; files stay isolated.
- 2026-10-07 — Playwright 1.63.0, exact pin; `PROWL_CHROMIUM` points it at the sandbox's Chromium.
- 2026-10-07 — Every job runs on a free standard Ubuntu runner, guarded by `workflows.test.ts`; GitHub's Copilot code-scanning agent spends Copilot quota, not minutes.
- 2026-10-07 — Local gate is `pnpm verify:changed` (lint, types, unit, build, size); every E2E spec runs in CI. Local E2E ran most of each story's time.
- 2026-10-07 — Chrome Web Store publishing uses API v2 from `scripts/cws-publish.mjs`, signed in via Workload Identity Federation, gated by an approved environment, uploading the attested release zip.
- 2026-10-07 — Store images are rendered from the E2E screenshots with the logo and tokens.
- 2026-10-07 — Maintainer's answers for US-030–043: team PRs are review requests to the viewer's teams (`read:org`), sections move to a bottom bar, grouping is a toggle, screenshots at 2x, the no-site-access guarantee is tested, the audit takes minor/patch only.
- 2026-10-08 — Release hardening: `main` ruleset, immutable `v*` tags on `main`, immutable releases with a Sigstore bundle; the zip's fixed time is local time.
- 2026-10-30 — Biome skips Markdown and YAML (2.6 would rewrite every doc); `codeql-action*` updates come as one group.
- 2026-11-01 — Biome enforces 300-line files and 50-line functions as errors (tests: file limit only); code is split by responsibility, never suppressed.
- 2026-11-09 — CI shards E2E across three runners with one final `Verify` check: CI time was the merge bottleneck.
- 2026-11-22 — Perf budget: panel startup JS 60 KB gzip (62 since 2027-01-01), CSS 12 KB, worker 36 KB, zip 400 KB, first render ≤ 150 ms. History: 60/30 KB (2026-10-06), 72/36 (2026-11-21), panel back to 60 after lazy chunks (2026-11-22).
- 2026-11-22 — Dependabot auto-merge: only `test-tooling` npm patch/minor updates with an unchanged build chain (`scripts/build-chain.mjs`), and Actions in workflows without release permissions or secrets.
- 2026-11-22 — Auto-merged Dependabot commits start no workflow on `main` (`GITHUB_TOKEN`); accepted and documented in `releasing.md`.
- 2026-11-22 — No workflow that deploys, releases or holds a secret restores a cache (any branch can write it), guarded by `workflows.test.ts`.
- 2026-11-22 — The store job is gated on a repository variable (`CWS_ITEM_ID`): a job calling a reusable workflow has no environment and reads environment variables as empty. An environment secret must be passed by name, as GitHub requires; guarded by `workflows.test.ts`.
- 2026-11-30 — The worker bundles no message catalog (35.1 → 23.5 KB gzip): only the panel entry hands English to `i18n`; the worker reads Chrome's catalog, or fetches the chosen one in `setLanguage`. Worker budget lowered from 36 to 27 KB. One build pass, no second config.
- 2026-12-05 — The maintenance mutations load on first use (`import()` in `MaintenanceActions.tsx`): `PrMenu`'s draft toggle kept them, and the PR mapping they import, in the startup chunk. Panel startup JS 59.9 → 56.8 KB gzip (58.6 before this round's notifications offer).
- 2026-12-24 — Publishing to Edge Add-ons is postponed and its release job removed: focus on Chrome first (roadmap in `status.md`).
- 2026-12-26 — The empty list shows the mascot asleep, rendered from a 3D model; the cat over an empty card read as a card in a list of cards. It wakes only when touched: a 14 KB still plus a strip of eyes, where a loop of it getting up cost 94 KB and moved next to the user's work.
- 2026-12-31 — One hover rule (`design.md`, "Hover and press"): the very light green veil of the cards, everywhere. Cards had it, while buttons, rows and menus were grey. Text links take the color of their text: they were green here and black there.
- 2026-12-31 — One shape per role, one edge per screen, one hue for the neutrals (`design.md`, "Spacing, size and shape" and "Patterns"). Each screen was fine alone, but buttons were square beside round cards, and greys were violet beside green ones. The fold says "Inactive": "Fold pull requests with no activity for" was not understood.
- 2027-01-01 — Card states and GitHub labels lose their fill and outline (replaces the filled chips of 2026-12-22): with every fact in a colored pill, "5 passed" weighed as much as "Conflicts". Color on the words is kept for what matters: a problem, Ready to merge, or how the PR ended.
- 2027-01-02 — File icons on the full page: 74 of Material Icon Theme's (MIT), copied into one SVG (16 KB in the zip) rather than the whole package (1,268). In color, the one exception to neutral icons: the colors are what makes a file type recognizable.
- 2027-01-02 — A card shows the reactions there are; only the full page offers to add another.

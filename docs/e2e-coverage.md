# E2E coverage of the spec

Every row of the brief's Decisions table, mapped to Playwright tests that run against the real
extension (`dist-e2e/` loaded in Chromium) and the mock GitHub (`tests/e2e/mock-github`).
Pure logic behind each row is also unit-tested (`src/**/*.test.ts`).

| Spec item | E2E test(s) |
|---|---|
| **Surface**: MV3, native side panel | `smoke` loads the extension, checks MV3 and `side_panel`; `shell` |
| **Scope**: authored by default | `poller` (default query), `list` › sections in a bar at the bottom |
| Scope presets: review requested (direct), mentioned, assigned, custom search | `scope` (every preset and a custom query reach `ProwlSearch`), `settings` › scope |
| Team review requests: one `team-review-requested-user:@me` search, filtered to the teams followed; teams discovered with `GET /user/teams`; missing `read:org` explained in Settings only; refresh on request | `teams` (discovery, the one search, counts including a draft, badge, axe; follow and unfollow in Settings; missing scope, then Refresh), `teams.filtering` (unfollowed teams filtered before the limit, more than ten teams, a refused team query retried), `scope` (the team preset reaches `ProwlSearch`) |
| Repo include / exclude | `scope` (`user:`/`-repo:` qualifiers and client-side exclusion), `settings` › include and exclude lists |
| **PR state**: CI rollup, review decision, mergeable/conflicts, draft, labels, last activity, age, unresolved comments | `list` › a card says everything about its pull request, labels show their color as a dot beside the name; `detail` › why it is blocked |
| **Notifications**: CI failed | `notifications` › CI going from pending to failed notifies once per observed failure |
| CI passed after failure, new review, approved, changes requested, new comment, ready to merge, merged/closed by someone else | `notifications` › every kind of change by someone else notifies with its own event |
| Per-event toggles, quiet hours | `notifications` › switched-off events and quiet hours; `settings` › the switches, quiet hours can cross midnight |
| Muted / snoozed PRs silent | `notifications` › a muted pull request produces no notification; `local-actions` |
| More than three events → one summary | `notifications` › more than three events in one poll become one summary |
| Action-icon badge | `badge` (attention count, red on failure, follows snooze/seen/mode, cleared by sign-out); `local-actions` |
| **Updates**: `chrome.alarms`, default 2 min, min 2 (`MIN_POLL_INTERVAL_MINUTES`) | `poller` › schedules the next; `settings` › reschedules polling when the interval changes and refuses less than 2 minutes; `cadence` (the inbox decides when to poll, the CI watch) |
| Rate-limit aware | `poller` › waits for the rate limit to reset, even for a forced poll; `errors` › rate limited |
| Backoff on errors | `errors` › offline: banner counts down to the retry; a GitHub error |
| **Actions**: approve | `review` › approves in one click |
| Request changes (confirm dialog) | `review` › requests changes only with a message, in a dialog |
| Comment | `review` › comments on your own pull request |
| Merge, method picker limited to repo, confirm | `merge` (methods, default, branch rules, confirm, cancel/Escape, refusal, no button without write access); `automerge` (auto-merge on and off, merge queue); `stacks` (a stack's ready run, which the dialog hands to toasts once GitHub accepted it) |
| Re-run failed checks | `maintenance` › re-runs failed Actions jobs and other failed check suites |
| Ready for review | `maintenance` › marks a draft ready for review |
| Hide until tomorrow (local), mute (local) | `local-actions` › hides out of the list and the badge, and back; mutes |
| Open in GitHub, copy link and branch name | `list` › opens the PR; `local-actions` › mutes, and copies its link and its branch |
| **Auth**: OAuth device flow | `device-flow` (approve, denied, device flow disabled, cancel) |
| PAT, classic or fine-grained | `auth` › classic, no-repo-scope warning, fine-grained warning, invalid token, sign-out |
| **Privacy**: cannot read or change the pages visited | `permissions` (the loaded e2e and production builds hold exactly the locked permissions and hosts); `settings.preferences` › privacy and permissions (the promise, the rows Chrome reports, axe in light and dark, the privacy link, settings sync adopting another device’s copy and never its own) |
| **Backend**: none, GitHub only | All E2E runs offline against the mock; `review` › never the token in errors; `performance` › no network on open |
| Errors, offline, revoked token | `errors` (401, 403 rate limit, 502, refused connection, stale data) |
| Keyboard and accessibility | `keyboard` (shortcuts, axe light/dark on list, expanded card, settings, shortcuts dialog); axe in every spec |
| Section bar at the bottom (US-033) | `list` › sections in a bar at the bottom (position, names, arrows / Home / End); fits 320 to 600 px wide panels, with the sections past the fourth under "More" (truncation, menu, selected More, Tab order, axe light/dark); keeps menus, toasts and keyboard focus clear of the bar |
| Visibility (replaces US-034 / hiding toggles) | `list.visibility` › drafts, bots and old commits stay visible; Appearance has no hide controls; no hidden reveal or counts summary |
| Inactive fold (2026-12-05) | `list.visibility` › folds the pull requests with no activity for 30 days (counted "Inactive" fold, tab counts the list, "No activity for 41 days" card, `j` reaches it, filter opens it, axe, Settings → Off); `badge` › an unseen PR in the fold is seen once opened |
| Card size (2026-12-23) | `settings.preferences` › compact cards show more pull requests, and open in full (height, hidden rows, menu and card opened, 320 px, axe, `list-compact` screenshot); `stacks` checks a stack's members in compact |
| Group PRs by repository (US-036) | `list.visibility` › groups pull requests by repository with its own switch, and folds a group (switch in Settings apart from the sort, headers and counts, fold by keyboard, `j` / `k` across headers and past a folded group, quick filter, folds survive Settings, axe light/dark); does not mark the cards of a folded group as seen; `list` › looks right grouped (axe light/dark, `list-grouped` screenshot) |
| Search | `search` › searches every section and GitHub at once, from a button in the header (merged and closed PRs, `is:closed` in one request, title, author, label, number, link, branch; the list does not move; "Search on GitHub"; axe, 320 px); `keyboard` (`/`, Escape); `list-context` (never restored) |
| Reading context and snooze (#50) | `list-context` › reopening restores the section and the folds but not the search; an all-hidden list uses the approved empty-state copy, opens one fold with focus, shows its end date and restores a PR via Unsnooze (axe); a changed check is unseen without a new `updatedAt` |
| Performance budget | `performance` › first list render ≤ 150 ms from cache |
| Sharp docs screenshots | `pnpm screenshots` saves every `saveScreenshot` at 2x (800 px wide); `tests/unit/images.test.ts` checks the committed sizes |

Flake check for v1.0.0: the full suite (93 tests) ran three times in a row, 93/93 each time.

## Settings simplification (2026-11-08)

`auth.spec.ts` covers GitHub-first sign-in, token/help disclosure and 320px layout;
`device-flow.spec.ts` covers access denied on GitHub, an OAuth App without the device flow, and cancel. Fixtures wait
only for visible finite animations before axe (closed disclosures cannot block scans).
`settings.spec.ts` covers the always-visible refresh interval, cost estimate, loaded limit and notification
choices surviving the master switch. `coverage.spec.ts` explains coverage only when more results exist (loaded count, View on GitHub, one past the limit found by a search).
`settings.spec.ts` also covers the settings home (one screen, quick settings, current values, keyboard, focus, Chrome's Back); `settings.preferences.spec.ts` finds the version and documentation under it; `settings.layout.spec.ts` runs axe on every page at 320 px and, in the seven languages, checks that no control covers its label or leaves its card.
`teams.spec.ts` follows and unfollows teams in Settings (organization groups, switches, Refresh;
the list has no team picker) and recovers from a missing `read:org`.
The cap is information, with no section error (unit coverage in `fetchPullRequests.teams.test.ts`
and `Settings.teams.test.tsx`). `first-run.spec.ts` replaces the deleted wizard spec: a fresh install lands on the list, with no
note or notification prompt, before and after a reload; no wizard or Account rerun remains.
Unit tests cover install/update markers, old progress, no-op defaults, immediate team saves,
cap labels, loading, no teams, singular counts and the single missing read:org notice.
`card-tools.spec.ts` runs on the rich list data with the on-device AI on: a summary and a CI explanation from a fake of Chrome's `LanguageModel` / `Summarizer` (installed with
`context.addInitScript`, since the real model cannot run in CI), review conversations, and a merge
queue position. Each passes axe and writes a screenshot (`local-ai`,
`review-threads`, `merge-queue`) shown in the README.
`stacks.spec.ts` covers a GitHub stack of six as one list item, its members on the rail, the merge confirmation and the `merge-async` call (the dialog closes once GitHub accepted it, focus back on Merge, and toasts report the outcome), with axe, and writes the `stack` screenshot.
Specs not mapped above: `design` (themes, reduced motion and transparency, icons), `i18n` and
`language`, `list.states`, `progressive-refresh`, `refresh-config`, `review-requested`,
`shell.signed-out` and `smoke` (Trusted Types).

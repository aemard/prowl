# Performance

## Budgets (enforced)

`pnpm size` (`scripts/check-size.mjs`) checks gzipped sizes against `perf-budget.json` after
every build, in `pnpm verify` and in CI, and prints each size next to its limit. It follows each
entry's static imports, so lazy chunks do not count toward first load.

| Budget | Limit (gzip) |
|---|---|
| Side panel JS loaded at startup | 60 KB |
| Side panel CSS | 12 KB |
| Service worker JS | 36 KB |
| Whole extension (every file of `dist/`, gzipped) | 400 KB |

`tests/e2e/performance.spec.ts` opens the side panel three times with a cached snapshot. The best
run must render the list (`performance.mark('prowl:list-rendered')`, from navigation start)
within **150 ms**, and opening the panel on a fresh list must make no GitHub call. On a list
older than a minute the panel asks the service worker for a poll and renders when it lands.

## How it stays fast

- **Render from cache.** The service worker stores the snapshot; the panel hydrates its signals
  from `chrome.storage.local` and renders before any network request. The panel never polls.
- **Small runtime.** Preact and `@preact/signals` are the only runtime dependencies: no CSS
  framework, no icon font (inline SVG).
- **Lazy chunks.** Settings, sign-in (onboarding, PAT and device flow), a card's expanded part
  (with the detail query), stack rows and the turn summary load on first use
  (`src/sidepanel/components/lazy.tsx`). The service worker never
  uses `import()`.
- **Cheap polling.** One GraphQL search per searched section (pages of 25), merge facts only for
  PRs that changed, check counts instead of check lists, details only on expand. Figures:
  [architecture.md, "Query cost"](architecture.md#query-cost).

## Headroom and next candidates (2026-11-29)

Measured with `pnpm build && pnpm size`; per-module gzip sizes from a `vite build --sourcemap`
with each chunk's bytes attributed to its sources.

| Budget | Used | Headroom |
|---|---|---|
| Panel startup JS | 55.1 KB | 4.9 KB |
| Panel CSS | 7.5 KB | 4.5 KB |
| Service worker JS | 34.5 KB | 1.5 KB |

Moving sign-in out of the startup chunk saved 3.1 KB of panel JS; the regrouped shared chunks
cost the worker 0.3 KB and the CSS 0.3 KB of per-file gzip overhead. The startup chunk holds
the list, the card, the header and the bundled English catalog (11.9 KB, shared with the worker,
the fallback for every other language). If a feature needs room, move these out next:

1. `lib/github/maintenanceActions.ts` and `components/MaintenanceActions.tsx` (1.4 KB): the
   expanded card already lazy-loads them; only `PrMenu`'s draft toggle keeps them at startup.
2. `ShortcutsDialog` (most of `components/Shortcuts.tsx`, 1.2 KB): opened only with `?`; the
   key handling (`useShortcuts`, `state/shortcuts.ts`) stays.
3. Rarely shown icons from `components/icons/index.ts` (5.8 KB for all of them), next to the
   lazy components that draw them.

The worker cannot load lazily (no `import()` in MV3 workers): room there only comes from
shrinking what it imports. Measured 2026-11-29, every module it bundles is one it runs; the one
large piece it barely needs is the bundled English catalog (11.8 KB of 34.5): in automatic mode
`t` reads `chrome.i18n`, and an explicit language fetches its packaged catalog. The plan when
the worker needs room: build it in its own Vite pass (no chunk shared with the panel) whose
`i18n` fetches `_locales/en/messages.json` like the other languages inside `setLanguage`, which
every worker path awaits before `t`; about 11 KB. Not done yet: a second build pass, and every
worker `t` must then follow `setLanguage`.

## Measuring

```sh
pnpm build && pnpm size
pnpm build:e2e && pnpm exec playwright test tests/e2e/performance.spec.ts   # prints render times
```

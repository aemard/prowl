# Prowl design language

Prowl lives in Chrome's side panel (360–500 px wide), next to whatever you are doing. It should
feel like part of the browser: calm, quick to scan, and out of the way until something needs you.
The look is minimal: neutral surfaces with a trace of the cards' green, one mint accent, small type,
and color only where it means something.

## Principles

1. **Typography does the work.** Hierarchy comes from size, weight and the muted text color, not
   from fills. Cards and the panel chrome are quiet glass surfaces on a plain background (see
   [Surfaces](#surfaces)).
2. **Color means state.** Hues are reserved for pull request state (CI, review, merge) and for
   the one primary action on a screen. Everything else is neutral.
3. **Never color alone.** Every state color is paired with an icon, a word or a shape
   (e.g. a red ✕ plus "2 failing"), so it reads in grayscale and for color-blind users.
4. **Dense but airy.** A 4 px grid, 12 px body text, 24 px controls in lists and 28 px elsewhere.
   Enough room to scan a dozen pull requests without scrolling, never cramped.
5. **Follow the system.** The panel and the website take the system's light or dark theme by
   default; Settings can force one. Both themes are designed, checked for contrast and
   screenshotted.
6. **Quiet motion.** 120–180 ms for controls, ease-out, only to show where something came from
   (a card arriving or leaving takes longer, see [Motion](#motion)). Off under
   `prefers-reduced-motion` (the spinner keeps turning, slowly, because it is the only
   progress signal).
7. **Short words.** Sentence case, verbs on buttons ("Merge", "Request changes"), no jargon
   beyond what GitHub itself uses.

## Brand

- **Name:** Prowl, a cat on the prowl, quietly keeping an eye on your pull requests.
- **Mark:** a friendly, round ivory cat with green eyes on a transparent background
  (`src/assets/logo.png`). The simple face stays recognizable in small sizes.
- **Colors:** ivory fur, green eyes, charcoal contours and warm pink details. The transparent
  artwork sits on the shared mint marketing surfaces or the application’s light and dark themes.
- **Artwork:** the approved cat artwork is stored in `src/assets/logo.png` with an alpha channel.
  `pnpm icons` resizes it without adding a background. The full-resolution transparent artwork
  is kept in `docs/brand/prowl-logo-transparent.png` for future marketing assets.
- **Icons:** `pnpm icons` rasterizes the artwork to `public/icons/icon-{16,32,48,128}.png`. 16–48 px
  use the full canvas; 128 px has 16 px of transparent padding around 96 px of artwork, as the
  Chrome Web Store asks. The panel shows the same artwork through `ProwlMark` (an `<img>`), and the
  website uses it as its favicon and header logo.
- **Sleeping cat:** the empty list's picture is a 3D render of the same cat with a transparent
  background (`SleepingCat`). It breathes, and opens its eyes for a moment when the pointer touches it;
  `prefers-reduced-motion` keeps it still. `docs/brand/sleeping-cat.py` models and renders its two files,
  `public/icons/sleeping-cat.avif` and `sleeping-cat-eyes.avif`, with Blender.
- **Yarn chase:** the full page's header has the same cat chasing a ball of yarn (`src/assets/yarn-chase.avif`, 62
  pictures in 4 s, and its last one). They are captures of the maintainer's own 3D cat game, seen from
  the side, 560 x 64 px at 2x, then cropped; the game is not in this repository.
- Use the word "Prowl" next to the mark in the panel header; don't recolor, outline or stretch it.

## Color

All colors live in `src/styles/tokens.css` and its imported `tokens.base.css`. Components use
semantic tokens only (`--color-*`, `--glass-*`). A unit test fails if any other stylesheet
contains a hex, `rgb()` or `hsl()` color.

### Themes

The panel follows the system theme by default (the `theme` setting defaults to `system`, shown
as "System"): light, or dark when the system prefers dark. Settings > Display can force one
through `<html data-theme="light">` or `<html data-theme="dark">`. The two dark blocks in
`tokens.css` must stay identical (tested). Each theme also sets `color-scheme`, so native
controls, scrollbars and `<select>` pickers match.

The palette is defined in OKLCH and written as hex: neutrals share the hue of the glass
surfaces (165°) at a very low chroma, so a dialog, a button and a card are one material, and every hue uses the same lightness steps per role, so tints look related.

### Neutral scale

Steps follow one rule in both themes: 1 is the app background and 12 is high-contrast text.

| Step | Use | Light | Dark |
|---|---|---|---|
| `--gray-1` | `bg`: panel background | `#ffffff` | `#101312` |
| `--gray-2` | `bg-subtle`: insets (expanded card) | `#f9fafa` | `#141917` |
| `--gray-3` | `bg-hover`, light `neutral-bg` | `#f1f4f3` | `#1b201e` |
| `--gray-4` | `bg-active`, `border-subtle`, light skeleton | `#eaedec` | `#212623` |
| `--gray-5` | dark skeleton shine and `neutral-bg` | `#e4e7e6` | `#262c29` |
| `--gray-6` | `border`: cards, labels, menus, dialogs | `#d9dedc` | `#313734` |
| `--gray-7` | `scrollbar`, dark `neutral-solid` | `#bfc5c2` | `#424a46` |
| `--gray-8` | `border-control` (3:1), `fg-disabled` | `#868e8a` | `#69716d` |
| `--gray-9` | reserve | `#767e7a` | `#7a827e` |
| `--gray-10` | reserve | `#6a726e` | `#8c9490` |
| `--gray-11` | `fg-muted`, `neutral-fg` | `#5b635f` | `#abb3af` |
| `--gray-12` | `fg` (light: the logo's ink) | `#1a201d` | `#eaedec` |

`--color-surface` is the overlay and button surface (menus, dialogs, toasts, secondary buttons):
`#ffffff` in light, `#181d1b` in dark (a step lighter than the background, since shadows barely
show on dark).

### State hues

Each hue has `-fg` (text and icons on any neutral surface), `-bg` (tinted background),
`-border` (outline chips) and `-solid` (strong fill under `--color-fg-on-solid` white text).
`accent` and `danger` also have `-solid-hover`. The accent is the exception for text on a fill:
in dark it is the light mint, so text on it is `--color-fg-on-accent` (white in light, the dark
background in dark). Primary buttons, a checked switch's thumb and solid accent badges use it.

| Hue | Means in Prowl | Pair with | Light fg / solid | Dark fg / solid |
|---|---|---|---|---|
| `accent` | Primary action, hover, focus, selection; not text links | | `#007467` / `#007a6d` | `#89ddcf` / `#89ddcf` |
| `success` | Checks passed, approved | check icon | `#1d7635` / `#217937` | `#60c473` / `#217937` |
| `danger` | Checks failed, changes requested, closed, destructive actions | ✕ icon | `#be222a` / `#c2272d` | `#fb817a` / `#c2272d` |
| `warning` | Merge conflicts, rate limited, offline, stale data | alert icon | `#a84811` / `#a84811` | `#f59569` / `#a84811` |
| `attention` | Checks pending, review required | dot icon | `#825b0c` / `#825b0c` | `#e8af4f` / `#825b0c` |
| `done` | Merged | merge icon | `#7447c8` / `#774bcb` | `#b49cf7` / `#774bcb` |
| `neutral` | Draft, counts, skipped checks | draft icon or text | `#5b635f` / `#5b635f` | `#abb3af` / `#424a46` |

The accent hue (182°) sits a little cooler than the logo's mint (177°) so it stays apart from
`success` green (148°).

### Contrast

Every text/background pair meets WCAG 2.2 AA: 4.5:1 for text (all Prowl text is below the
"large text" size, so the stricter ratio applies everywhere), 3:1 for UI component boundaries,
focus indicators and graphics. Hairline separators (`border-subtle`, `border`) are decorative and
not listed. Disabled controls are exempt, but keep their label legible.
`src/styles/tokens.test.ts` computes this table from the token stylesheets and fails when a pair drops
below its minimum or when this table is out of date (it prints the new table to paste here).

<!-- contrast:start -->
Text, 4.5:1 minimum. Each cell is `light / dark`.

| Text token | `bg` | `bg-subtle` | `bg-hover` | `bg-active` | `surface` | `tint` |
|---|---:|---:|---:|---:|---:|---:|
| `fg` | 16.56 / 15.86 | 15.83 / 15.09 | 14.96 / 14.01 | 14.05 / 13.05 | 16.56 / 14.49 | 15.25 / 12.96 (`accent-bg`) |
| `fg-muted` | 6.19 / 8.72 | 5.92 / 8.30 | 5.59 / 7.70 | 5.25 / 7.17 | 6.19 / 7.96 | 5.70 / 7.13 (`accent-bg`) |
| `neutral-fg` | 6.19 / 8.72 | 5.92 / 8.30 | 5.59 / 7.70 | 5.25 / 7.17 | 6.19 / 7.96 | 5.59 / 6.64 (`neutral-bg`) |
| `accent-fg` | 5.68 / 11.84 | 5.44 / 11.27 | 5.14 / 10.46 | 4.82 / 9.74 | 5.68 / 10.82 | 5.24 / 9.68 (`accent-bg`) |
| `success-fg` | 5.68 / 8.58 | 5.44 / 8.16 | 5.14 / 7.58 | 4.82 / 7.06 | 5.68 / 7.84 | 5.17 / 5.80 (`success-bg`) |
| `danger-fg` | 6.08 / 7.58 | 5.82 / 7.22 | 5.50 / 6.70 | 5.16 / 6.24 | 6.08 / 6.93 | 5.45 / 6.43 (`danger-bg`) |
| `warning-fg` | 5.83 / 8.35 | 5.58 / 7.95 | 5.27 / 7.38 | 4.95 / 6.87 | 5.83 / 7.63 | 5.21 / 7.00 (`warning-bg`) |
| `attention-fg` | 6.09 / 9.50 | 5.82 / 9.04 | 5.50 / 8.39 | 5.16 / 7.81 | 6.09 / 8.68 | 5.53 / 7.80 (`attention-bg`) |
| `done-fg` | 6.04 / 8.04 | 5.77 / 7.65 | 5.46 / 7.11 | 5.12 / 6.62 | 6.04 / 7.35 | 5.43 / 6.75 (`done-bg`) |

Text on solid fills (`fg-on-accent` on the accent, `fg-on-solid` on the rest), 4.5:1 minimum.

| Background | Light | Dark |
|---|---:|---:|
| `accent-solid` | 5.24 | 11.84 |
| `accent-solid-hover` | 6.79 | 13.38 |
| `success-solid` | 5.45 | 5.45 |
| `danger-solid` | 5.80 | 5.80 |
| `danger-solid-hover` | 7.47 | 4.90 |
| `warning-solid` | 5.83 | 5.83 |
| `attention-solid` | 6.09 | 6.09 |
| `done-solid` | 5.75 | 5.75 |
| `neutral-solid` | 6.19 | 9.13 |

UI components and graphics, 3:1 minimum.

| Foreground | Background | Light | Dark |
|---|---|---:|---:|
| `border-control` | `bg` | 3.36 | 3.72 |
| `border-control` | `bg-subtle` | 3.21 | 3.54 |
| `border-control` | `surface` | 3.36 | 3.40 |
| `focus` | `bg` | 5.24 | 11.84 |
| `focus` | `bg-subtle` | 5.01 | 11.27 |
| `focus` | `surface` | 5.24 | 10.82 |
| `accent-solid` | `bg` | 5.24 | 11.84 |
| `fg-on-solid` | `border-control` | 3.36 | 5.02 |
<!-- contrast:end -->

GitHub label colors are user-defined, so they never carry text: a label is its
name in `fg-muted` after a 6 px dot of the label's color (`--label-color`). The name
carries the meaning, so the dot needs no contrast; a faint `--color-fg` ring keeps near-white and
near-black dots visible in both themes. An E2E test checks every rendered dot against its label.

## Surfaces

The panel background is solid. PR cards, stack rows, the sticky header and the floating
section bar are rounded "glass" surfaces: `--glass-card` /
`--glass-solid` fills, a `--glass-edge` border, a `--glass-rim` top highlight and
`--glass-shadow`, defined per theme in `tokens.css`. Cards are slightly translucent; the header
and the section bar are opaque (`App.css`), since cards scroll under them. Under
`prefers-reduced-transparency` cards use the opaque `--glass-solid`. Menus, dialogs and expanded
details keep opaque reading surfaces.
There are no pointer-tracking reflections or hover lifts.

### Hover and press

One rule: what you can press takes the same very light green veil, in `--duration-fast`.
`--color-hover` is 22 % of `accent-bg`, `--color-press` 60 %; what is selected has `accent-bg` in
full with accent text, so hovered never looks selected. Do not add another hover color. The veil is
faint on purpose: icons and tabs also darken, and keyboard focus has its own ring.

| What | Hover | Press |
|---|---|---|
| Buttons (secondary, ghost), icon buttons, menu items, section tabs, settings rows, repository headers | `hover` | `press` |
| A card's summary | `hover` | |
| Primary and danger buttons | their `-solid-hover` | |
| Text controls without a ground (segmented choices, a fold's summary) | text goes from `fg-muted` to `fg` | |
| Text links / title links | a thicker underline / an underline | |

## Typography

System UI font (`--font-sans`), so Prowl matches the browser chrome on every OS; `--font-mono`
for branch names and SHAs. Numbers in badges use tabular figures.

| Token | Size / line height | Use |
|---|---|---|
| `--text-xs` / `--leading-xs` | 10 / 14 px | Small counts (`Badge size="sm"`), card flags. Never for sentences. |
| `--text-sm` / `--leading-sm` | 11 / 16 px | Metadata (repo#number, time), hints, labels, small buttons, badges |
| `--text-md` / `--leading-md` | 12 / 18 px | Body default, controls |
| `--text-lg` / `--leading-lg` | 13 / 20 px | PR card titles, dialog titles, empty-state titles |
| `--text-xl` / `--leading-xl` | 16 / 22 px | The header title, the Settings heading |
| `--text-2xl` / `--leading-2xl` | 20 / 26 px | The device-flow code only |

The scale is one step smaller than Chrome's own UI text so a 400 px panel shows more pull
requests; page zoom and the OS text scale still enlarge it, since every size is in CSS px.
Weights: `--weight-regular` 400 (body), `--weight-medium` 500 (buttons, labels),
`--weight-semibold` 600 (headings, PR titles). Long titles wrap; branch names and labels truncate
with an ellipsis and keep the full text in `title`.

## Spacing, size and shape

- **Spacing:** 4 px grid: `--space-1` 4, `-2` 8, `-3` 12, `-4` 16, `-5` 20, `-6` 24, `-8` 32,
  `-10` 40, `-12` 48 px, plus `--space-0-5` (2) and `--space-1-5` (6) for optical alignment.
- **Controls:** `--control-sm` 24 px (dense rows), `--control-md` 28 px (default); 24 px is the
  WCAG 2.2 minimum target size, so nothing interactive is smaller. Icons `--icon-sm` 12,
  `--icon-md` 16 (also avatars), `--icon-lg` 20 px.
- **Radius:** three shapes. What holds content is a card: `--radius-glass-card` 21 (PR cards and
  their expanded details, stack rows, dialogs, settings groups, section bar items). What you press
  or type in is a control: `--radius-lg` 10 (buttons, fields, menu items, segmented controls). What
  states a fact is a pill: `--radius-full` (badges, counts; also switches, avatars and the
  header's round buttons). What sits inside a card or floats over it is between the first two:
  `--radius-glass-field` 15 (threads, AI answers, menus, toasts, the search field, hovered rows).
  Small parts: `--radius-xs` 3 (stack bar segments), `--radius-sm` 4 (skeleton lines, keys),
  `--radius-md` 8 (the chosen segment inside its control). The page's own chrome is rounder, `--radius-glass-island` 23
  (the header), `--radius-glass-bar` 26 (the section bar). A unit test
  rejects any other raw radius, color or duration outside the token stylesheets.
- **Borders and focus:** `--border-width` 1 px. Focus: `--focus-width` 2 px solid
  `--color-focus` at `--focus-offset` 2 px, set once in `base.css` on `:focus-visible`; text
  inputs show a ring on any focus. A PR card with keyboard focus in its summary (`j` / `k` land on
  its chevron) gets the same ring around the whole card; focus in its expanded details does not.
- **Elevation:** `--shadow-sm` (switch thumb), `--shadow-md` (menus, toasts), `--shadow-lg`
  (dialogs), stronger in dark; glass surfaces use `--glass-shadow`.
- **Layers:** `--z-sticky` 10 (header, section bar), `--z-menu` 40, `--z-toast` 50; dialogs and
  `Menu` use the browser top layer.
- **Insets:** the sticky header sets `--app-inset-top` (`--chrome-header-inset`, 77 px) and the section bar
  `--app-inset-bottom` (`--chrome-bar-inset`, 87 px, for a `--chrome-bar-height` 62 px bar floating
  12 px above the bottom) on `:root`. Nothing may sit under them: content ends above the bar, focus and `scrollIntoView`
  stop clear of both (`scroll-padding`), toasts and menus rise above the bar (menus measure the
  element marked `data-bottom-bar`), and a card behind the bar does not count as seen.

## Motion

| Token | Value | Reduced motion | Use |
|---|---|---|---|
| `--duration-fast` | 120 ms | 0 ms | Hover, press, switch thumb, menu in |
| `--duration-normal` | 180 ms | 0 ms | Dialog and toast in |
| `--duration-spin` | 800 ms | 1600 ms | Spinner rotation (essential, kept) |
| `--duration-shimmer` | 1400 ms | animation off | Skeleton shimmer (decorative) |
| `--duration-card-mark` | 500 ms | animation off | Card activity label icon popping in |
| `--duration-card-arrive` | 700 ms | animation off | A new card unfolding into the list |
| `--duration-card-activity` | 1100 ms | animation off | Card tint wash, merge or close exit, activity label |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | | State changes |
| `--ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | | Things entering |

Use the duration tokens for every transition and animation (a unit test rejects raw ones), so
`prefers-reduced-motion: reduce` collapses them in one place. Purely decorative animations switch
off in their own stylesheet instead, as do the card arrival and merge or close exits
(`PullRequestCardMotion.css`), which run longer to show where a card came from or went.

## Icons

`src/sidepanel/components/icons/` holds 16 px inline-SVG Preact components using `currentColor`.
They are decorative (`aria-hidden`) unless given a `label`, which makes them `role="img"`.
Only the icons a bundle imports are shipped.

**License:** the paths come from [Octicons](https://github.com/primer/octicons) v19.38.0,
GitHub's icon set, so states look the way GitHub users expect. Octicons are under the MIT License,
Copyright (c) 2026 GitHub Inc. The full license text ships with the extension in
`public/THIRD_PARTY_NOTICES.txt` (the minifier drops license comments, so a file is used). To add
an icon, copy the `d` of its 16 px SVG into `icons/index.ts` as
`export const NameIcon = /* @__PURE__ */ createIcon('...')`. `ProwlMark` and `StackIcon`
(`icons/StackIcon.tsx`: layered sheets, stroked so they read at 16 px, for a GitHub stack) are
Prowl's own artwork.

| Icon | Meaning in Prowl |
|---|---|
| `GitPullRequestIcon`, `GitPullRequestDraftIcon`, `GitPullRequestClosedIcon`, `GitMergeIcon` | PR open, draft, closed, merged |
| `CheckIcon`, `XIcon`, `DotFillIcon`, `SkipIcon` | Checks passed, failed, pending, skipped; approve; close |
| `CheckCircleFillIcon`, `XCircleFillIcon`, `AlertIcon`, `AlertFillIcon`, `InfoIcon` | Toast and banner tones, conflicts, field errors |
| `CommentIcon`, `CommentDiscussionIcon`, `EyeIcon`, `EyeClosedIcon`, `PersonIcon`, `PeopleIcon`, `MentionIcon`, `FileDiffIcon` | Comments, unresolved conversations, review required (and the Review section), an all-hidden section, show again, author (and Assigned), team reviews, mentioned, changes requested |
| `SyncIcon`, `GearIcon`, `KebabHorizontalIcon`, `ChevronDownIcon`, `ChevronUpIcon`, `ChevronRightIcon`, `ArrowLeftIcon` | Refresh, settings, more actions, expand, navigate, back |
| `PulseIcon` | Last activity on GitHub, beside its age, so it is not taken for the opening date |
| `SearchIcon`, `FilterIcon`, `BellIcon`, `BellSlashIcon`, `ClockIcon`, `LinkExternalIcon`, `LinkIcon`, `CopyIcon` | Search, custom section, notifications, muted, hide until tomorrow (and the rate-limit and stale banners), leads to GitHub, copy link, copy |
| `ArchiveIcon` | The "Inactive (N)" fold, so it never looks like the hidden fold's clock |
| `SignOutIcon`, `MarkGithubIcon`, `KeyIcon`, `PlusIcon`, `TrashIcon`, `PencilIcon`, `InboxIcon`, `CloudOfflineIcon` | Account, sign-in, token (and the rejected-token banner), add/remove/edit, empty list, offline (and the offline banner) |


## Components

Import each from its own module (`components/ui/Button`), not from a barrel, so a view only pulls
in the CSS it uses. Every component takes `class` for layout tweaks. Variants are `data-*`
attributes (`data-variant`, `data-size`, `data-tone`) styled in the component's `.css` file.

| Component | Use it for | Key props | Accessibility |
|---|---|---|---|
| `Button` | Any text action | `variant` primary / secondary (default) / danger / ghost, `size` sm (24) / md (28), `icon`, `loading` | Native `<button type="button">`; `loading` sets `aria-busy` + `aria-disabled`, keeps focus, ignores clicks and submits |
| `IconButton` | Toolbar and row actions | required `label`, `variant` ghost / secondary, `size`, `pressed`, `loading` | `label` is the `aria-label` and tooltip; `pressed` sets `aria-pressed` |
| `Badge` | PR state, counts | `tone` (7 hues), `variant` subtle / solid / outline / plain (icon and word, no fill), `size` sm (16) / md (18), `icon`, `title` | Text inside, never color only; truncates with ellipsis |
| `Avatar` | A person or bot next to their name | `src` (a person icon without one), `title` | Decorative (`alt=""`): the login is always in text beside it; 16 px, round |
| `Spinner` | Indeterminate progress | `size` 12–24, `label` | Decorative unless `label`, then `role="status"` |
| `Skeleton` | Loading placeholders | `shape` text / circle / rect, `width`, `height` | `aria-hidden`; put `aria-busy` and a label on the loading container |
| `Dialog` | Confirmations, composers | `open`, `onClose`, `title`, `description`, `footer`, `initialFocus`, `closeOnBackdrop` | Native modal `<dialog>`: top layer, inert page, Tab trapped, Esc closes, focus returns to the opener; named by the title, described by the description |
| `Menu` | Overflow actions, single choice lists | `trigger` render prop, `items` (`MenuItem` or `'separator'`), `align` start / end, `label` | APG menu button: Enter / Space / ↓ open on the first item, ↑ on the last, arrows wrap, Home / End, type-ahead, Esc and Tab close and return focus; `checked` makes `menuitemradio`; follows its trigger on scroll |
| `Switch` | Settings that apply immediately | `checked`, `onChange`, `label`, `description`, `hideLabel`, `disabled` | `role="switch"` button with `aria-checked`, 40 × 24 hit target (28 × 16 track), labelled by its visible label; the thumb position also shows state |
| `TextField` | Text input and textarea | `label`, `value`, `onValueChange`, `type`, `multiline`, `hint`, `error`, `icon`, `hideLabel`, `inputRef` | Visible `<label>`; `aria-describedby` error + hint; `aria-invalid` and an icon on error |
| `Select` | Short single-choice lists in forms | `label`, `value`, `options`, `onValueChange`, `hint`, `error` | Native `<select>`: keyboard and screen readers for free |
| `ToastRegion`, `showToast`, `dismissToast` | Action outcomes ("Approved #42", "Copied") | `message`, `tone` info / success / danger, `action`, `durationMs` | One polite `aria-live` region, always mounted; max 3; 5 s (8 s for errors), paused on hover and focus; `durationMs: 0` stays until dismissed |
| `Segmented` | A choice of two or three short words, all in view | `label`, `value`, `options`, `hint`, `onValueChange` | Native radios in a labelled `radiogroup`; the choice is outlined in forced colors |
| `EmptyState` | Empty lists and searches | `title`, `description`, `icon` or `art`, `action`, `headingLevel` | Real heading at the level you choose |
| `ProwlMark` | Logo in the header | `size` (20), `label` | An `<img>` of `logo.png`; decorative (`alt=""`) next to the word "Prowl", named by `label` alone |

`Field` (label, hint, error layout plus `.ui-control` chrome) is internal to `TextField` and
`Select`. `cx.ts` has `cx()` for class names, the shared `Tone` type and `focusableIn()`.

### Feature components

Built from the components above, in `components/` (behaviour is in each file's header comment):

| Component | Look |
|---|---|
| `PullRequestCard` | A glass card, one thing per row: the author's avatar, repo#number and "Opened 9 d ago by alice" ("No activity for 40 days" in the inactive fold), last activity, menu and chevron; the title (link to GitHub, 2 lines, whole when expanded); the status chips; then labels and counts, a row left out when there are none. Short of room "by alice" drops out whole, then the age; labels share one line with the counts: at most three, the last ellipsized down to 4em, the rest counted in "+N" (`CardLabels`, measured) and named in tooltips and the description. 14 px padding, 8 px between rows. What changed since the last look is only in the description (`prNews.ts`). With Card size on Compact, a collapsed card is two lines: title and controls, then number, last activity and unfilled chips, wrapping when short of room. The chevron is a sibling of the title link, never inside it, and its description lists every fact the card shows (`describePullRequest`). |
| `PullRequestDetails` | The expanded part, each fact once: one "Actions for #N" fieldset first, then "Merge status" (one icon and line per blocker the rest of the card does not say: conflicts, behind, approvals missing, branch rules; left out when there is none), Checks (failures first, passed folded), conversations and Reviewers. "Required" marks the checks and conversations the base branch insists on. |
| `StatusBanner` | A strip under the header: tone icon, semibold title, then `--text-sm` lines: what the user can do or why in plain words (never the title again, never GitHub's raw message, which is the line's tooltip), and "Showing the list updated 5 min ago." (outside the live region); at most one `sm` button. `danger` for a rejected token and GitHub errors, `warning` for rate limits, offline and stale data; text stays `--color-fg` on the tint, so icon and words carry the meaning. |
| `NotifyOffer` | Laid out like `StatusBanner`, on the accent tint, under it: "Notify me when a pull request needs me?", one line on the default events, Enable (primary `sm`) and Not now (ghost). Shown once a list has loaded while notifications are off; both buttons hand focus to `main`, Enable confirms with a toast. |
| `SectionTabs` | The floating bar at the bottom: up to five equal slots (icon, count `Badge`, short label; the selected one on an accent tint), past five a "More" `Menu`. The first section is the default tab; a tab chosen before is restored. APG tabs with one tab stop. Icons and short names per kind are in `KINDS` (`views/sectionKinds.ts`). On the full page it is at the bottom of the list, and its column is wide enough (340 px) for five whole labels. |
| `Changes` | The full page's diff, in the list's room: the files on the left by folder (name, conversations, a check when viewed; the one being read on the hover veil in accent; added, removed and renamed files have a small Octicon), a column one can widen. Above them, **Display** (side by side, white space, every file open or folded) and, past one commit, a `Select` of what to show: all the changes, those since one's own last review, or one commit, which can only be read. Then one frame per file (`--radius-glass-field`) with path, +/− counts a Viewed check box and a menu (copy the path, GitHub) in its header, which stays in view. Side by side, a removed line faces the one that replaces it, and a conversation is on the side it is about. "Show more lines" at each cut. Words changed in a line have a 2 px underline in `success-fg` / `danger-fg`. Rows in the code font, `success-bg` / `danger-bg` behind the code and a + or − sign, never color alone; keywords `done-fg`, texts `accent-fg`, comments `fg-muted`. The line number is the button that comments on it (a + on hover), one tab stop per file, up and down between lines; Shift takes in the lines between. Comments not sent yet say so and add a primary Send button to the actions. |
| `Actions` | The full page's checks: one frame per workflow, one `details` per job (icon, name, time, Required), failed ones open on their errors (a red edge; grey for warnings) and steps. |
| `GitHubHtml`, `Discussion` | A description or comment as GitHub rendered it, in Prowl's type; headings are bold paragraphs, so the page's outline stays Prowl's. A description past 320 px is cut, with Show all. |
| `FullPage.css`, `FullPageDetails` | The full page from 1100 px. Header: no island, the cat after its ball of yarn in the middle, at 45 %: `yarn-chase.avif` plays once when the page opens (`--duration-yarn-chase`), then `yarn-chase-end.avif` stays, alone with reduced motion; a Beta mark that goes to the issues. List: a 340 px column of one-line rows (`CardRow`): main status icon (`mainStatus`; its words are in the tooltip and the description), title, number, which goes to GitHub; the open one on `--color-bg-active` with a 3 px accent edge and a heavier title. Pull request: one card with the rest of the room, in order where it lives and its statuses, its title (`h2`, `--text-2xl`), then a bar that stays in view with three tabs (`pr-views`) and what one comes to do (review, or Merge on one's own). Text stops at 820 px, code takes it all. **Details** opens a 260 px column beside it: what blocks the merge, reviewers, deployments, labels, the other actions. Settings keep one 640 px column. |
| `RepoGroup` | A repository's header in a grouped list: chevron, `owner/name` in `--text-sm` semibold, count badge; folded, its cards are not rendered. |
| `StackItem` | A GitHub stack as one item: stack icon, name and base, progress bar with its legend (fact counts, see [Glossary](#glossary)) and Merge; opened, its cards on a numbered rail. |
| `MergeAction`, `MergeDialog` | Every merge (now, auto-merge, merge queue, a stack's run): emphasized only when ready; the dialog repeats the blockers, the method and the commit title. |
| `SettingsHome` | One screen: quick settings (notifications, theme, card size), then one row per page (black icon, name, what it is set to now, chevron), the account, About. Each opens a short page (`SETTINGS_PAGES`) with a back button beside its title. On a page, a label and its select or number share a line. |
| `RepoFilter`, `NumberField`, `SettingsGroup` | Settings building blocks: mono chips with a remove button; a number field that saves as you type; one glass card of a settings page, titled (`h3`) only when the page's title does not name it. |
| `ReviewThreads`, `LocalAi`, `Deployments`, `SignOutDialog` | Expanded-card extras; a URL off GitHub is shown as text, never a link. |

**Status chips** (`prStatus.ts`): an icon and a word, no fill. Only what matters is in color: problems
(failing, changes requested, conflicts), Ready to merge, and how it ended. The rest (passed,
pending, approved, review required, draft, auto-merge) is muted and only its icon keeps the hue:
Draft (neutral); CI "2 failing" / "3 pending" / "8 passed" (none without
checks); Approved / Changes requested / Review required (hidden on drafts); Conflicts (warning),
In merge queue, Auto-merge, or Ready to merge (success, replacing Approved and passing checks).
Chips state facts, never orders, one per fact, and none for a fact another chip already says.

### Glossary

One word per state, everywhere Prowl names it: card chips, the stack legend, the badge tooltip,
notifications and the expanded card. Facts take GitHub's words. Counts use the "N + fact"
phrases below with one/other plurals.

| State | Fact (chip, detail) | Counted (badge tooltip, stack legend) |
|---|---|---|
| Draft | Draft | 1 draft · 2 drafts |
| Checks failing (blocking) | 2 failing · Checks failing: … | 1 with failing CI |
| Checks running | 3 pending · Checks running: … | 1 with CI running |
| Changes requested | Changes requested | 1 with changes requested |
| Review required | Review required | 1 with review required |
| Conflicts | Conflicts | 1 with conflicts |
| Ready to merge | Ready to merge | 1 ready to merge |
| None of the above yet | (no chip) | 1 not ready to merge |
| Merging by itself | In merge queue · Auto-merge | |

Sections have two names on purpose: a short one where room is scarce (the section bar, `KINDS`
in `views/sectionKinds.ts`) and the full one wherever the section is named in a sentence or a
list (Settings, the bar's tooltip, the "More" menu, the tab panel's accessible name,
`sectionLabel`). A custom section shows its own name in both.

| Section | Bar (short) | Settings, tooltip, "More" (full) |
|---|---|---|
| `authored` | Mine | Created by me |
| `review_requested` | Review | Review requested |
| `team_review_requested` | Teams | Team reviews |
| `mentioned` | Mentions | Mentioned |
| `assigned` | Assigned | Assigned to me |

A stack's legend is one item per fact its members have, in the bar's colors (ready, blocked,
in progress, draft) with a swatch, never "Ready / Blocked / In progress".

## Patterns

- **One edge.** On a screen, titles, notes and what the cards hold start on the same line (the
  card's hairline and `--space-4`), and controls end on the same one.
- **Actions are buttons, references are links.** In a row of actions everything is a button, a
  link to GitHub included (`GitHubButtonLink`, with the external icon). An underlined link belongs
  in text or next to what it refers to.
- **One control per setting.** A setting shown in two places (theme, card size) uses the same
  control in both.
- **No browser defaults showing:** a native `<summary>` has our chevron, a search field our cross.
- **One primary button per view.** Destructive confirmations put Cancel first and a `danger`
  button last; `initialFocus` goes to the least destructive control.
- **Rows** use `size="sm"` controls; rows that touch an edge draw their focus ring inside
  (negative `outline-offset`).
- **Loading:** skeletons that match the final layout for first loads; refreshes keep the data and
  spin the refresh `IconButton`.
- **Folds at a section's end:** PRs set aside stay counted in place: a ghost `sm` toggle with its
  own icon and count ("Inactive (2)" with `ArchiveIcon`, then "Hidden (1)" with
  `ClockIcon`), `aria-expanded`, and a flat labelled list under it (each card names its
  repository). A fold never hides silently: the section's tab counts its main list only.
- **Feedback:** a toast for action results, inline errors for validation and for a failed action
  inside a dialog, a `StatusBanner` for persistent problems.

# Accessibility

Prowl targets WCAG 2.2 AA in the side panel and on the website.

## Keyboard

Everything is reachable with Tab and operable with Enter/Space. In the list:

| Keys | Action |
|---|---|
| `j` / `↓` | Next pull request |
| `k` / `↑` | Previous pull request |
| `Enter` / `Space` | Expand or collapse the focused pull request |
| `o` | Open the focused pull request on GitHub |
| `s` | Hide the focused pull request until tomorrow (Undo in its toast) |
| `r` | Refresh now |
| `/` | Filter pull requests |
| `?` | Show keyboard shortcuts (also in the account menu) |
| `Esc` | Close a dialog or menu, collapse a pull request |
| `Alt+P` / `⌘⇧P` | Open or close Prowl from any page (chrome://extensions/shortcuts) |

The keys also show where their action is: the refresh button's tooltip and the menus.

Shortcuts never fire while typing in a field, inside a menu or a dialog, or with Ctrl, Cmd or
Alt held. Arrows, `o` and `s` only act inside the list, so they keep their normal meaning
elsewhere. Settings → Keyboard shortcuts lists them all; its "Single-key shortcuts" switch (on by default, synced) turns every
character key above off (WCAG 2.1.4): speech input or a stray key then cannot move, hide or
refresh; the arrows, Enter, Space and Esc keep working, and the `?` dialog (still in the account
menu) says the shortcuts are off.
Grouped by repository (a setting), each repository header is a button in an `h2` (Tab, then
Enter or Space folds it); `j` / `k` and the arrows still go from card to card, skip the cards of a
folded group (they are not rendered), and from a header go to the nearest card after or before it.
Menus follow the ARIA menu pattern (arrows, Home/End, Esc); dialogs are native `<dialog>`s that
trap focus and return it to the control that opened them.

## Links and buttons

- What takes the user somewhere is a link: settings and their pages, going back, signing in again,
  every GitHub page. What does something is a button. A link may look like a button (`ButtonLink`,
  `IconLink`), never the reverse. In a menu too: an item with an `href` is a link
  (`role="menuitem"`), and Space opens it like the others.
- A text link is underlined in the color of its text, everywhere; one that stands alone and leaves
  for GitHub ends with `LinkExternalIcon`. A title link underlines on hover. A button that opens a menu
  or a list ends with a chevron, unless it is an icon (`⋯`, the avatar).
- Links to GitHub say "Opens in a new tab" as their description; Ctrl, Cmd or Shift with a click
  keep Chrome's own behavior.

## Screen readers

- Cards: the title is a link named after the PR; the expand button describes every fact on the
  card (CI, reviews, merge state, labels, activity), so status is never only a color or an icon.
  Who opened a pull request is written out ("Opened 9 d ago by alice"), not only shown as an
  avatar.
- Grouped lists keep list semantics: the section's list holds one item per repository, each with
  a heading button ("acme/web 2 pull requests", expanded or collapsed) and a list named after the
  repository, so a screen reader can jump by heading and hears how many cards are inside.
- Toasts (`role=region` "Messages", polite live region) report every action's outcome.
- A refresh the user asks for (button or `r`) is announced ("Updated. 12 pull requests." or the
  error). Background polls stay silent.
- Banners for a revoked token or errors use `role=alert`; rate-limit and offline notices use
  `role=status`.

## Visual

- All text and UI tokens meet AA contrast in light and dark (checked by `src/styles/tokens.test.ts`
  against the table in `docs/design.md`); a label's own color only fills a dot beside its name,
  which uses the muted text token.
- Forced colors (Windows contrast themes): what a background shows is also drawn with a border,
  switches included.
- Visible focus ring on every control; `prefers-reduced-motion` turns off non-essential motion.
- A focused element is never hidden under the sticky header or the section bar: both keep
  scrolling clear of them (`scroll-padding`).
- Settings is a home of links, each named with what it is set to, and one short page per topic:
  opening a page moves focus to its title, going back returns it to the link.
- Layout works from 320 px to full width without horizontal scrolling.

## How it is tested

- Every screen and dialog runs axe (`expectNoA11yViolations`) in E2E, in light and dark:
  onboarding, device flow, list, expanded card, review and merge dialogs, sign-out, settings,
  banners and the shortcuts dialog (`tests/e2e/*.spec.ts`, see `tests/e2e/keyboard.spec.ts`).
  The helper first lets running transitions and animations end: axe reads the colors it finds, so
  a scan during a theme switch can report contrast that is gone 120 ms later.
- Component tests query by role and accessible name, not by class.
- The website is checked with axe and Lighthouse (accessibility 100) on every page.

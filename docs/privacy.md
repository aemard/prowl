# Privacy

*Last updated 2 January 2027.*

Prowl is a browser extension that runs on your device. It has no server of its own, no account
and no analytics. The only service it talks to is GitHub.

**Prowl cannot see or change the pages you visit: it has no access to your tabs or their
content.** Chrome enforces that, not a promise: see [Permissions](#permissions).

## What stays on your device

Prowl keeps its data in the extension storage of your browser profile (`chrome.storage.local`),
which Chrome does not sync to other devices. Prowl does not encrypt it, so anyone who can read
your browser profile can read your token.

- **Account:** your GitHub token, its type, scopes and expiry date (when GitHub gives one), and
  your login, name and avatar address.
  Removed when you sign out.
- **Pull requests:** the pull requests last fetched, with title, author, labels, branches, CI,
  review and merge state. Removed when you sign out.
- **Teams:** the organizations and names of the GitHub teams you belong to, for Team reviews.
  Removed when you sign out.
- **Poll state:** when Prowl last polled, and any error or rate-limit wait. Removed when you
  sign out.
- **Notification record:** the ids of events already reported, in `chrome.storage.session`.
  Removed when you sign out or Chrome closes.
- **Quiet-hours digest:** the events quiet hours held back (pull request title, number and what
  happened), until the digest shows them. Dropped after a day; removed when you sign out.
- **Settings:** your sections and search queries, the teams you unfollowed, repository filters, poll interval,
  notification choices, quiet hours and display preferences (language, theme, sort, grouping,
  badge, shortcuts, on-device AI). Removed when you uninstall Prowl.
- **Local choices:** which pull requests you hid, muted or have seen, by pull
  request id. Removed when you uninstall Prowl.
- **Observed activity:** the useful CI/review facts seen then, for detecting activity changes.
  Removed when you sign out or replace your token.
- **Panel organization:** the selected section, folded repositories, whether you dismissed the
  notifications offer, whether the full page shows changes side by side, and, while you go from
  the panel to the full page or back, the id of the open pull request. Scoped to the current
  account. Removed when you sign out. Search text is kept only while the panel stays open.
- **Unsent comments and change requests:** kept only in the memory of the panel or full page until sent, it
  closes or the account changes. Never written to browser storage or sent automatically.

Nothing is stored anywhere else, and none of it is sent to the Prowl project.

Translations ship inside the extension. Chrome selects the display language locally; translating
the interface sends no text to a translation service and requires no additional permissions.

## Who Prowl talks to

- **`api.github.com`:** on every poll, and when you act on a pull request. Prowl sends your token
  in the `Authorization` header and the search queries built from your settings, and, when you use
  the search field, what you type in it. An action you
  start, such as approving, is sent as you. Between polls, once a minute, Prowl also asks
  whether your GitHub notifications changed (`GET /notifications` with `If-Modified-Since`, no
  more often than GitHub's `X-Poll-Interval` allows); it only reads whether a pull request thread
  was updated since the last check, to decide whether to poll now, and never marks anything as
  read. While CI runs on one of your own pull requests that changed in the last hour, Prowl polls
  every 2 minutes until it ends; CI on other people's pull requests waits for the next scheduled
  poll. After GitHub rejects your token, Prowl stops asking anything until
  you sign in again or press Refresh. When a Chrome window comes to the front, Prowl may
  refresh: it learns only that a window got focus, never which page it shows.
- **`github.com`:** only when you choose "Continue with GitHub". Prowl sends the OAuth App's public
  client id and the one-time device code, to get a token. Chrome asks you to allow this host
  first, and you can say no.
- **`avatars.githubusercontent.com`:** when the panel shows a picture. It is a plain image
  request, with no token.

When you turn on **On-device AI in Chrome** (in Settings, off by default) and click
Summarize or Explain the failure on a card, Prowl reads that pull request's description,
latest comments and reviews and failing-check reports from `api.github.com`, and hands them to
Gemini Nano, the model Chrome runs on your device. Chrome downloads the model once, after you
click "Download the model"; the text and the answer stay on your device and are not stored.

When you show a pull request on the full page, Prowl also reads its description, its
discussion with the reactions to it and, under Changes, the files it changes and which ones you viewed, its commits (and the changes of one, or a file's other lines, when you ask for them), and under
Actions its jobs with their steps and errors, all from
`api.github.com`. They stay in that tab's memory, like comments you have not sent yet, and are never
stored. Images in them are not loaded: they are links to GitHub.

Your token only ever goes to `api.github.com`. When you open a pull request, Prowl opens its
`github.com` page in a normal browser tab, and it opens nothing that is not on GitHub.

Prowl's content security policy lets its pages run scripts from the extension itself only, and
connect to `api.github.com` and `github.com` only. It cannot load code from, or send data to,
anywhere else. What GitHub does with the requests it receives is covered by the
[GitHub General Privacy Statement](https://docs.github.com/site-policy/privacy-policies/github-general-privacy-statement).

## What Prowl never does

- No analytics, telemetry, crash reports, advertising or tracking.
- No reading or changing of the pages you browse: Prowl has no content scripts and no access to
  other sites or to your tabs ([Permissions](#permissions)).
- No selling or sharing of data. Prowl has no server that could receive it.
- No remote code. Everything it runs ships inside the extension.

## Permissions

An extension can only touch a page if its manifest asks Chrome for that. Prowl's manifest asks for
the six things below and nothing else, so Chrome gives it no way to read or change the pages you
visit. The build fails if the manifest gains any other permission, site or capability, and a
second test checks the same on the built extension loaded in Chrome. To see the live list, open
**Privacy and permissions** in Prowl's Settings, or `chrome://extensions`, Prowl, Details.

| Permission | What it allows | What Chrome's install prompt shows |
|---|---|---|
| `sidePanel` | Show Prowl in the browser's side panel | Nothing |
| `storage` | Keep your settings and the data above on your device | Nothing |
| `alarms` | Wake Prowl on a schedule to check GitHub, even when the panel is closed | Nothing |
| `notifications` | Tell you when a pull request changes. Chrome shows them on your device. | "Display notifications" |
| `api.github.com` | Send requests to GitHub's API with your token, to read your pull requests and act on them | "Read and change your data on api.github.com" |
| `github.com` (optional) | Send the sign-in requests of "Continue with GitHub" | Nothing at install. Chrome asks when you choose "Continue with GitHub"; Prowl gives it back when the sign-in ends, and when you sign out. |

Chrome's sentence for site access is the same for every site: "Read and change your data on
api.github.com" does not mean your browsing. api.github.com answers programs with data, not web
pages, and a site permission cannot run code in a page without the `scripting` permission or a
declared content script, which Prowl does not have.

**Settings sync is off unless you turn it on** (Settings > Privacy and permissions). When it is on,
your settings, and only your settings, are copied to `chrome.storage.sync`, which Chrome keeps
in your Google account and copies to Chrome on your other computers. The copy carries a random
id Prowl makes for the device (it names nothing about you), so each device can tell its own
copy from the others'. Your token, the pull
requests Prowl fetched, your teams, panel organization and local PR choices never go there. The
choice is per device.

The manifest also declares one keyboard shortcut (`commands`: Alt+P, ⌘⇧P on Mac, for the toolbar icon, which opens the side panel;
change it at chrome://extensions/shortcuts). A shortcut is not a permission: Chrome shows no
warning for it, and it gives Prowl no access to pages or data.

### What Prowl can never do

Prowl has none of the permissions that would let it, and the lock above keeps it that way.
It cannot:

- **Read, inject code into or change any web page.** No content scripts, no `scripting` and no
  `activeTab` permission, and no access to any site but GitHub's.
- **See which sites you visit or list your tabs.** No `tabs`, `history` or `webNavigation`
  permission.
- **Watch, block or rewrite the requests of other sites.** No `webRequest` or
  `declarativeNetRequest` permission.
- **Read your cookies or passwords.** No `cookies` permission and no access to the sites that
  set them.
- **Be driven by a web page or another extension.** The manifest has no `externally_connectable`,
  and Prowl ignores messages from any sender but itself.
- **Run code that did not ship with it.** The content security policy allows scripts from the
  extension only.

### The one thing a site permission still shows

Chrome lets an extension with access to a site read the address and title of that site's own
tabs. For Prowl that could only be a tab showing api.github.com, or github.com while you sign in.
Prowl never asks: its code only opens new tabs, and a test fails if it calls anything else on
`chrome.tabs`.

## Your choices

- **Sign out** from the account menu in the panel. It deletes your token and the fetched data
  from your browser. It does not revoke the token at GitHub.
- **Revoke access at GitHub.** For "Continue with GitHub", remove Prowl under Settings,
  Applications, Authorized OAuth Apps. For a token you pasted, delete it under Settings,
  Developer settings, Personal access tokens.
- **Uninstall** Prowl on `chrome://extensions`. Chrome deletes everything Prowl stored.

## This website

The website is static. It sets no cookies, runs no scripts, uses system fonts and loads nothing
from other sites. It is hosted on GitHub Pages, which may keep server logs under GitHub's own
privacy statement.

## Changes and questions

Prowl is open source, so every change to this page is in the repository's history. Questions,
and corrections if something here does not match what Prowl does, are welcome as an
[issue on GitHub](https://github.com/aemard/prowl/issues).

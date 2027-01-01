/**
 * The full page: the panel's own document in a tab. Wide enough, it shows the sections, the list
 * and one open pull request side by side (`FullPage.css`); narrower, it is the panel.
 */
import { signal } from '@preact/signals';

/** Same width as the media query in `FullPage.css`. */
const query = window.matchMedia('(min-width: 1100px)');
/** Three columns: one pull request is open at a time, beside the list. */
export const wide = signal(query.matches);
query.addEventListener('change', () => {
  wide.value = query.matches;
});

/** This document is the full page, not the side panel. */
export const isFullPage = location.search === '?page';

/**
 * ponytail: always a new tab. Going back to one already open means acting on existing tabs, and
 * `docs/privacy.md` promises that Prowl only ever opens new ones.
 */
export async function openFullPage(): Promise<void> {
  await chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel/index.html?page') });
}

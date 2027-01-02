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

/** The list leaves its room to the pull request: while reading changes, or as the user prefers. */
export const listFolded = signal(false);
/** The pull request's facts stand beside it. Closed until asked for, then kept from one to the next. */
export const aboutOpen = signal(false);

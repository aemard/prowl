import { batch } from '@preact/signals';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { filterQuery, listScroll, searchOpen } from '../state/listContext';
import { settings, snapshot } from '../state/store';
import { ArrowLeftIcon, SearchIcon } from './icons';
import { IconButton } from './ui/IconButton';
import { TextField } from './ui/TextField';

/** Opens the search screen with the cursor in its field (`/`, or the button). */
export function openSearch(): void {
  // The results take the place of a section's list, once there is one.
  if (!snapshot.value || !settings.value.sections.some(({ enabled }) => enabled)) return;
  if (searchOpen.value) document.querySelector<HTMLElement>('.header__search input')?.focus();
  else {
    listScroll.current = document.documentElement.scrollTop;
    searchOpen.value = true;
  }
}

/** Set by `closeSearch` for the button, which only comes back with the next render. */
let returnFocus = false;

/** Back to the list, where it was. */
function closeSearch(): void {
  returnFocus = true;
  batch(() => {
    searchOpen.value = false;
    filterQuery.value = '';
  });
}

export function SearchButton() {
  useLayoutEffect(() => {
    if (returnFocus)
      document
        .querySelector<HTMLElement>('.header__search-button')
        // The list goes back to where it was scrolled: a sticky element would pull it up.
        ?.focus({ preventScroll: true });
    returnFocus = false;
  }, []);
  if (!snapshot.value || !settings.value.sections.some(({ enabled }) => enabled)) return null;
  return (
    <IconButton
      class="header__search-button"
      label={t('searchPullRequests')}
      shortcut={settings.value.singleKeyShortcuts ? '/' : undefined}
      onClick={openSearch}
    >
      <SearchIcon />
    </IconButton>
  );
}

/** The header of the search screen: the way back, and the field on the rest of the line. */
export function SearchField() {
  const input = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    input.current?.focus();
  }, []);
  return (
    <>
      <IconButton label={t('backToPullRequests')} onClick={closeSearch}>
        <ArrowLeftIcon />
      </IconButton>
      <div class="header__search">
        <TextField
          label={t('searchPullRequests')}
          hideLabel
          type="search"
          icon={<SearchIcon />}
          placeholder={t('searchPullRequests')}
          value={filterQuery.value}
          onValueChange={(value) => {
            filterQuery.value = value;
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            closeSearch();
          }}
          autoComplete="off"
          spellcheck={false}
          inputRef={input}
        />
      </div>
    </>
  );
}

import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { filterQuery, searchFocused } from '../state/listContext';
import { settings, snapshot } from '../state/store';
import { SearchIcon } from './icons';
import { IconButton } from './ui/IconButton';
import { TextField } from './ui/TextField';

/** Opens the search and puts the cursor in it (`/`, or the button). */
export function focusSearch(): void {
  searchFocused.value = true;
  // Not there yet when it was closed: it takes the focus as it opens.
  document.querySelector<HTMLElement>('.header__search input')?.focus();
}

function SearchButton() {
  // The results take the place of a section's list, once there is one.
  if (!snapshot.value || !settings.value.sections.some(({ enabled }) => enabled)) return null;
  return (
    <IconButton
      class="header__search-button"
      label={t('searchPullRequests')}
      shortcut={settings.value.singleKeyShortcuts ? '/' : undefined}
      onClick={focusSearch}
    >
      <SearchIcon />
    </IconButton>
  );
}

/**
 * The search of every pull request: a button in the header, and the field that replaces the title while it
 * is used or holds text, so opening it moves nothing below. Escape empties and closes it.
 */
export function SearchField() {
  const input = useRef<HTMLElement>(null);
  const escaped = useRef(false);
  const open = searchFocused.value || filterQuery.value !== '';
  useLayoutEffect(() => {
    if (searchFocused.peek()) input.current?.focus();
    else if (escaped.current)
      document.querySelector<HTMLElement>('.header__search-button')?.focus();
    escaped.current = false;
  }, [open]);
  // Settings takes the header over: coming back with a text must not take the focus.
  useLayoutEffect(
    () => () => {
      searchFocused.value = false;
    },
    [],
  );
  if (!open) return <SearchButton />;
  return (
    <div class="header__search">
      <TextField
        label={t('searchPullRequests')}
        hideLabel
        type="search"
        icon={<SearchIcon />}
        placeholder={t('searchPlaceholder')}
        value={filterQuery.value}
        onValueChange={(value) => {
          filterQuery.value = value;
        }}
        onFocus={() => {
          searchFocused.value = true;
        }}
        onBlur={(event) => {
          // Leaving Chrome's window keeps the field: its element is still the active one.
          if (document.activeElement !== event.currentTarget) searchFocused.value = false;
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          escaped.current = true;
          filterQuery.value = '';
          searchFocused.value = false;
        }}
        autoComplete="off"
        spellcheck={false}
        inputRef={input}
      />
    </div>
  );
}

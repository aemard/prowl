import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { hideSpaces } from '../../lib/diffRows';
import type { ChangedFile } from '../../lib/github/files';
import { formatNumber, t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { changes, spacesHidden, viewedFiles } from '../state/changes';
import { shortcutFor } from '../state/shortcuts';
import { settings } from '../state/store';
import { type OnLines, talksOn } from './FileChanges';
import { CheckIcon, CommentDiscussionIcon, SearchIcon } from './icons';
import { TextField } from './ui/TextField';

/** From this many files on, a field finds one by its name. */
const FILTER_FROM = 8;

/** Room for the bar that stays at the top: a file under it is the one being read. */
const TOP = 60;

/** A line of a changed file, after the change. */
export interface LinePlace {
  path: string;
  line?: number;
}

/** `j`, `k` and `x`, in place of the list's keys while the changes are shown. */
function useKeys(
  box: RefObject<HTMLElement>,
  { move, view }: { move: (step: number) => void; view: () => void },
) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const { key, ctrlKey, metaKey, altKey, target } = event;
      if (key !== 'j' && key !== 'k' && key !== 'x') return;
      // `x` is a shortcut where `j` is one: not in a field, nor with single keys turned off.
      const like = { key: 'j', ctrlKey, metaKey, altKey, target };
      if (!shortcutFor(like, settings.value.singleKeyShortcuts)) return;
      event.preventDefault();
      event.stopPropagation();
      if (key === 'x') view();
      else move(key === 'j' ? 1 : -1);
    };
    // The arrows scroll: the list they move in is not there.
    const onArrow = (event: KeyboardEvent) => {
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') event.stopPropagation();
    };
    const root = box.current;
    // Before the list's own keys.
    document.addEventListener('keydown', onKey, true);
    root?.addEventListener('keydown', onArrow);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      root?.removeEventListener('keydown', onArrow);
    };
  }, []);
}

/**
 * Where the reader is among the files, on `goTo` at first, and the keys that move there: `j` and `k` to the
 * next and previous file, `x` to mark it as viewed. On this view they replace the list's.
 */
export function useFileKeys(list: ChangedFile[] | undefined, goTo?: LinePlace) {
  const count = list?.length ?? 0;
  const box = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  // The keys read it from here: two typed in a row come before the next render.
  const now = useRef(0);
  const setAt = (index: number) => {
    now.current = index;
    setCurrent(index);
  };
  const files = () => [...(box.current?.querySelectorAll<HTMLElement>('.diff') ?? [])];
  const show = (index: number, open = false) => {
    const file = files()[index];
    const details = file?.querySelector('details');
    if (!details) return;
    if (open) details.open = true;
    file?.scrollIntoView();
    file?.querySelector('summary')?.focus({ preventScroll: true });
    setAt(index);
  };
  useEffect(() => {
    const index = list?.findIndex(({ path }) => path === goTo?.path) ?? -1;
    if (index < 0) return;
    show(index, true);
    const line = files()[index]?.querySelector(`[data-after="${goTo?.line}"]`);
    line?.scrollIntoView({ block: 'center' });
    line?.querySelector<HTMLElement>('button.diff__number')?.focus({ preventScroll: true });
  }, [count]);
  useEffect(() => {
    const pane = box.current?.closest('.pr-detail');
    if (!pane) return;
    const follow = () => {
      const { top, bottom } = pane.getBoundingClientRect();
      const reading = (file: HTMLElement) => {
        const at = file.getBoundingClientRect();
        return at.bottom > top + TOP && at.top < bottom;
      };
      const all = files();
      // The last files cannot scroll to the top: the one gone to counts while it is in view.
      const focused = all.findIndex((f) => f.contains(document.activeElement) && reading(f));
      setAt(Math.max(0, focused < 0 ? all.findIndex(reading) : focused));
    };
    pane.addEventListener('scroll', follow, { passive: true });
    return () => pane.removeEventListener('scroll', follow);
  }, [count]);
  useKeys(box, {
    move: (step) => show(now.current + step),
    view: () => files()[now.current]?.querySelector<HTMLElement>('.diff__viewed input')?.click(),
  });
  return { box, current: Math.min(current, Math.max(0, count - 1)), show };
}

interface IndexProps {
  pr: PullRequest;
  files: ChangedFile[];
  on: OnLines;
  /** The file being read. */
  current: number;
  onShow: (index: number, open: boolean) => void;
}

function FileLink({
  file,
  viewed,
  talks,
  current,
  onShow,
}: {
  file: ChangedFile;
  viewed: boolean;
  talks: number;
  current: boolean;
  onShow: () => void;
}) {
  const item = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (current) item.current?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  return (
    <button
      type="button"
      class="changes__file"
      title={file.path}
      aria-current={current ? 'location' : undefined}
      data-viewed={viewed}
      ref={item}
      onClick={onShow}
    >
      <span class="changes__name">{file.path.slice(file.path.lastIndexOf('/') + 1)}</span>
      {talks > 0 && (
        <span class="diff__talks" title={t('conversations')}>
          <CommentDiscussionIcon size={12} /> {formatNumber(talks)}
        </span>
      )}
      {viewed && (
        <span class="changes__viewed" title={t('viewed')}>
          <CheckIcon size={12} />
          <span class="sr-only">{t('viewed')}</span>
        </span>
      )}
    </button>
  );
}

/** The files by folder, in GitHub's order, with their place in it. */
function byFolder(files: ChangedFile[], words: string) {
  const folders = new Map<string, { file: ChangedFile; index: number }[]>();
  files.forEach((file, index) => {
    if (!file.path.toLowerCase().includes(words)) return;
    const folder = file.path.slice(0, file.path.lastIndexOf('/') + 1);
    folders.set(folder, [...(folders.get(folder) ?? []), { file, index }]);
  });
  return [...folders];
}

/** Every file, by folder, to go to one; and how the changes are shown. */
export function FileIndex({ pr, files, on, current, onShow }: IndexProps) {
  const [words, setWords] = useState('');
  const viewed = viewedFiles.value[pr.id];
  const all = changes.value[pr.id]?.files;
  const spaces = all !== undefined && hideSpaces(all) !== all;
  if (files.length < 2 && !spaces) return null;
  return (
    <nav class="changes__index" aria-label={t('files')}>
      {viewed && (
        <p class="pr-detail__label">
          {t('filesViewed', formatNumber(viewed.size), formatNumber(files.length))}
        </p>
      )}
      {files.length >= FILTER_FROM && (
        <TextField
          label={t('filterFiles')}
          hideLabel
          type="search"
          icon={<SearchIcon />}
          placeholder={t('filterFiles')}
          value={words}
          onValueChange={setWords}
          autoComplete="off"
          spellcheck={false}
        />
      )}
      {spaces && (
        <label class="changes__spaces">
          <input
            type="checkbox"
            checked={spacesHidden.value}
            onChange={() => {
              spacesHidden.value = !spacesHidden.value;
            }}
          />
          {t('hideWhitespace')}
        </label>
      )}
      {byFolder(files, words.trim().toLowerCase()).map(([folder, inside]) => (
        <details key={folder} class="changes__folder" open>
          <summary title={folder}>{folder || '/'}</summary>
          <ul>
            {inside.map(({ file, index }) => (
              <li key={file.path}>
                <FileLink
                  file={file}
                  viewed={viewed?.has(file.path) ?? false}
                  talks={talksOn(file, on)}
                  current={index === current}
                  onShow={() => onShow(index, true)}
                />
              </li>
            ))}
          </ul>
        </details>
      ))}
      {settings.value.singleKeyShortcuts && files.length > 1 && (
        <p class="changes__keys">
          <kbd>j</kbd> <kbd>k</kbd> {t('files')}
          {viewed && (
            <>
              {' '}
              <kbd>x</kbd> {t('viewed')}
            </>
          )}
        </p>
      )}
    </nav>
  );
}

import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PartPath } from '../../lib/github/commits';
import type { ChangedFile } from '../../lib/github/files';
import { formatNumber, t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { viewedFiles } from '../state/changes';
import { shortcutFor } from '../state/shortcuts';
import { settings } from '../state/store';
import { DisplayMenu, PartPicker } from './DiffOptions';
import { type OnLines, talksOn } from './FileChanges';
import { FileIcon } from './FileIcon';
import {
  CheckIcon,
  CommentDiscussionIcon,
  DiffAddedIcon,
  DiffRemovedIcon,
  DiffRenamedIcon,
  SearchIcon,
} from './icons';
import { TextField } from './ui/TextField';
import './FileIndex.css';

/** From this many files on, a field finds one by its name. */
const FILTER_FROM = 8;

/** Room for the bar that stays at the top: a file under it is the one being read. */
const TOP = 60;

/** A line of a changed file, after the change. */
export interface LinePlace {
  path: string;
  line?: number;
}

/** `j`, `k`, `n`, `p` and `x`, in place of the list's keys while the changes are shown. */
function useKeys(box: RefObject<HTMLElement>, keys: Record<string, () => void>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const { key, ctrlKey, metaKey, altKey, target } = event;
      const act = Object.hasOwn(keys, key) && keys[key];
      if (!act) return;
      // They are shortcuts where `j` is one: not in a field, nor with single keys turned off.
      const like = { key: 'j', ctrlKey, metaKey, altKey, target };
      if (!shortcutFor(like, settings.value.singleKeyShortcuts)) return;
      event.preventDefault();
      event.stopPropagation();
      act();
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

/** To the next conversation of the diff, or the one before, from the one in focus or in view. */
function goToTalk(box: HTMLElement | null, step: 1 | -1) {
  const talks = [...(box?.querySelectorAll<HTMLElement>('.diff .review-thread') ?? [])];
  const from = (box?.closest('.pr-detail')?.getBoundingClientRect().top ?? 0) + TOP;
  const here = talks.findIndex((talk) => talk.contains(document.activeElement));
  const below = talks.findIndex((talk) => talk.getBoundingClientRect().top > from);
  const next = below < 0 ? talks.length : below;
  const talk = talks[here >= 0 ? here + step : step > 0 ? next : next - 1];
  talk?.scrollIntoView({ block: 'center' });
  // On Reply, when one can.
  const control =
    talk?.querySelector<HTMLElement>('.review-thread__actions button') ??
    talk?.querySelector<HTMLElement>('a, button');
  control?.focus({ preventScroll: true });
}

/**
 * Where the reader is among the files, on `goTo` at first, and the keys that move there: `j` and `k` to the
 * next and previous file, `n` and `p` to the conversations, `x` to mark the file as viewed. On this view they replace the list's.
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
    j: () => show(now.current + 1),
    k: () => show(now.current - 1),
    n: () => goToTalk(box.current, 1),
    p: () => goToTalk(box.current, -1),
    x: () => files()[now.current]?.querySelector<HTMLElement>('.diff__tools input')?.click(),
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
  part: PartPath | '';
  onPart: (part: PartPath | '') => void;
}

/** What happened to the file, when it was not only edited. */
function FileStatus({ status }: Pick<ChangedFile, 'status'>) {
  if (!status) return null;
  const [Icon, name] = {
    added: [DiffAddedIcon, t('fileAdded')] as const,
    removed: [DiffRemovedIcon, t('fileRemoved')] as const,
    renamed: [DiffRenamedIcon, t('fileRenamed')] as const,
  }[status];
  return (
    <span class="changes__status" data-status={status} title={name}>
      <Icon size={12} />
      <span class="sr-only">{name}</span>
    </span>
  );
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
      <FileIcon path={file.path} />
      <span class="changes__name">{file.path.slice(file.path.lastIndexOf('/') + 1)}</span>
      <FileStatus status={file.status} />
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

/** The keys of this view that have something to do. */
function Keys({ files, talks, viewed }: { files: boolean; talks: boolean; viewed: boolean }) {
  return (
    <p class="changes__keys">
      {files && (
        <span>
          <kbd>j</kbd> <kbd>k</kbd> {t('files')}
        </span>
      )}
      {talks && (
        <span>
          <kbd>n</kbd> <kbd>p</kbd> {t('conversations')}
        </span>
      )}
      {viewed && (
        <span>
          <kbd>x</kbd> {t('viewed')}
        </span>
      )}
    </p>
  );
}

/** Every file, by folder, to go to one; and how the changes are shown. */
export function FileIndex({ pr, files, on, current, onShow, part, onPart }: IndexProps) {
  const [words, setWords] = useState('');
  // The marks are for all the changes of a file.
  const viewed = part ? undefined : viewedFiles.value[pr.id];
  const talks = on.threads.size > 0;
  return (
    <nav class="changes__index" aria-label={t('files')}>
      <div class="changes__options">
        <p class="pr-detail__label">
          {viewed
            ? t('filesViewed', formatNumber(viewed.size), formatNumber(files.length))
            : t('files')}
        </p>
        <DisplayMenu pr={pr} />
      </div>
      <PartPicker pr={pr} part={part} onPart={onPart} />
      {part && <p class="pr-detail__hint">{t('commentFromAllChanges')}</p>}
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
      {settings.value.singleKeyShortcuts && (
        <Keys files={files.length > 1} talks={talks} viewed={!!viewed} />
      )}
    </nav>
  );
}

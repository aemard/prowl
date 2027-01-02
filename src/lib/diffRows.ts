/** What the full page does with a file's diff before showing it. Pure. */
import type { ChangedFile, DiffRow } from './github/files';

const bare = (text: string) => text.replace(/\s/g, '');

/**
 * `rows` with the lines that differ in white space only shown as unchanged. ponytail: where as
 * many lines were removed as added, one for one; a statement put on more lines stays a change.
 */
function withoutSpaces(rows: DiffRow[]): DiffRow[] {
  const out: DiffRow[] = [];
  const endOf = (kind: DiffRow['kind'], from: number) => {
    let to = from;
    while (rows[to]?.kind === kind) to++;
    return to;
  };
  let at = 0;
  while (at < rows.length) {
    const middle = endOf('del', at);
    const end = endOf('add', middle);
    const removed = rows.slice(at, middle);
    const added = rows.slice(middle, end);
    const moved =
      removed.length === added.length &&
      removed.every(({ text }, index) => bare(text) === bare(added[index]?.text ?? ''));
    if (end === at) out.push(...rows.slice(at, at + 1));
    else if (moved)
      added.forEach((row, index) => {
        out.push({ ...row, kind: 'same', before: removed[index]?.before });
      });
    else out.push(...removed, ...added);
    at = Math.max(at + 1, end);
  }
  return out;
}

const cache = new WeakMap<ChangedFile[], ChangedFile[]>();

/** `files` without the changes of white space; the same array when there are none. */
export function hideSpaces(files: ChangedFile[]): ChangedFile[] {
  const known = cache.get(files);
  if (known) return known;
  const hidden = files.map((file) => {
    const rows = withoutSpaces(file.rows);
    return rows.length === file.rows.length ? file : { ...file, rows };
  });
  const result = hidden.some((file, index) => file !== files[index]) ? hidden : files;
  cache.set(files, result);
  return result;
}

/** Lock files, minified code and source maps: written by a tool, so folded on arrival. */
export const isGenerated = (path: string) =>
  /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|go\.sum|bun\.lockb|[^/]+\.(?:lock|map|min\.js|min\.css))$/.test(
    path,
  );

/** Lines GitHub left out above a part of the diff, or below the last: the first and last one. */
export interface Gap {
  from: number;
  /** Absent below the last part: the end of the file is not known yet. */
  to?: number;
  /** What to take from a line number to have the one before the change. */
  shift: number;
}

/** The gap above each `hunk` row, by its index, and the one below the last row, by the length. */
export function gapsOf(rows: DiffRow[]): Map<number, Gap> {
  const gaps = new Map<number, Gap>();
  // A file added or removed is there whole.
  if (!rows.some(({ kind }) => kind === 'same')) return gaps;
  let next = 1;
  let shift = 0;
  rows.forEach((row, index) => {
    if (row.kind === 'hunk') {
      const first = rows[index + 1];
      const to = (first?.after ?? (first?.before ?? 0) + shift) - 1;
      if (to >= next) gaps.set(index, { from: next, to, shift });
    } else if (row.after) next = row.after + 1;
    if (row.kind === 'same') shift = (row.after ?? 0) - (row.before ?? 0);
  });
  // GitHub shows three lines after a change: fewer is the end of the file.
  if (rows.slice(-3).every(({ kind }) => kind === 'same'))
    gaps.set(rows.length, { from: next, shift });
  return gaps;
}

/** Lines shown at a time. */
export const MORE = 30;

/**
 * The `count` lines of `gap` next to the code already shown, from the lines of the file: its last
 * ones, or its first ones below the last part. `left` is how many more there are.
 */
export function linesOf({ from, to, shift }: Gap, lines: string[], count: number) {
  const end = to ?? lines.length;
  const size = Math.max(0, Math.min(count, end - from + 1));
  const start = to === undefined ? from : end - size + 1;
  const rows = lines.slice(start - 1, start - 1 + size).map(
    (text, index): DiffRow => ({
      kind: 'same',
      before: start + index - shift,
      after: start + index,
      text,
    }),
  );
  return { rows, left: Math.max(0, end - from + 1 - size) };
}

/** A line to show, or the cut between two parts with how many lines it still hides. */
export interface ShownRow {
  row: DiffRow;
  /** Not part of the diff: GitHub takes no comment there. */
  extra?: boolean;
  /** The gap this cut opens, by its index in `gapsOf`. */
  gap?: number;
}

/** The rows of a file with the hidden lines asked for (`counts`, by gap) once `lines` are read. */
export function shownRows(
  rows: DiffRow[],
  lines: string[] | undefined,
  counts: Readonly<Record<number, number>>,
): ShownRow[] {
  const gaps = gapsOf(rows);
  const opened = (index: number) => {
    const gap = gaps.get(index);
    if (!gap) return { extra: [], more: false };
    const { rows: found, left } = linesOf(gap, lines ?? [], counts[index] ?? 0);
    const extra = lines ? found.map((row) => ({ row, extra: true })) : [];
    return { extra, more: !lines || left > 0 };
  };
  const shown = rows.flatMap((row, index): ShownRow[] => {
    if (row.kind !== 'hunk') return [{ row }];
    const { extra, more } = opened(index);
    const cut = more ? [{ row, gap: index }] : extra.length > 0 ? [] : [{ row }];
    return [...cut, ...extra];
  });
  const last = opened(rows.length);
  const end: ShownRow = { row: { kind: 'hunk', text: '' }, gap: rows.length };
  return [...shown, ...last.extra, ...(last.more ? [end] : [])];
}

/**
 * The line of the page each row is on when the two versions are side by side: a removed one faces
 * the one that replaces it, and the others take both sides.
 */
export function sideBySide(shown: ShownRow[]): number[] {
  let left = 1;
  let right = 1;
  return shown.map(({ row: { kind } }) => {
    if (kind === 'del') return left++;
    if (kind === 'add') return right++;
    const at = Math.max(left, right);
    left = right = at + 1;
    return at;
  });
}

/** The start and end of what changed in a line. */
export type Changed = [number, number];

/**
 * What changed inside the lines that replace one another, to mark it in both: between the
 * beginning and the end they share. Nothing for lines with little in common, all new.
 */
export function changedWords(rows: DiffRow[]): Map<DiffRow, Changed> {
  const marks = new Map<DiffRow, Changed>();
  rows.forEach((row, index) => {
    if (row.kind !== 'del' || rows[index - 1]?.kind === 'del') return;
    const block = rows.slice(index);
    const size = block.findIndex(({ kind }) => kind !== 'del');
    if (size < 1) return;
    const added = block.slice(size, size * 2);
    for (const [at, now] of added.entries()) {
      const was = block[at];
      if (now.kind !== 'add' || !was) break;
      const shortest = Math.min(was.text.length, now.text.length);
      let start = 0;
      while (start < shortest && was.text[start] === now.text[start]) start++;
      let end = 0;
      while (end < shortest - start && was.text.at(-1 - end) === now.text.at(-1 - end)) end++;
      const shared = bare(now.text.slice(0, start) + now.text.slice(now.text.length - end));
      if (shared.length * 3 < bare(now.text).length) continue;
      marks.set(was, [start, was.text.length - end]);
      marks.set(now, [start, now.text.length - end]);
    }
  });
  return marks;
}

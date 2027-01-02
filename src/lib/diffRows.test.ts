import { describe, expect, it } from 'vitest';
import { changedWords, hideSpaces, isGenerated, shownRows, sideBySide } from './diffRows';
import { type ChangedFile, parsePatch } from './github/files';

const fileOf = (patch: string): ChangedFile => ({
  path: 'a.ts',
  additions: 0,
  deletions: 0,
  rows: parsePatch(patch),
});
const text = (rows: ReturnType<typeof shownRows>) =>
  rows.map(({ row, gap, extra }) =>
    row.kind === 'hunk' ? `cut ${gap}` : `${extra ? '·' : ''}${row.before}/${row.after}`,
  );

describe('hideSpaces', () => {
  it('shows lines that only moved as unchanged, and keeps the others', () => {
    const files = [fileOf('@@ -1,4 +1,4 @@\n-if (a) {\n-b()\n+if (a)  {\n+  b()\n-c\n+d\n e')];
    const [file] = hideSpaces(files);
    expect(file?.rows.map(({ kind, before, after }) => [kind, before, after])).toEqual([
      ['hunk', undefined, undefined],
      ['same', 1, 1],
      ['same', 2, 2],
      ['del', 3, undefined],
      ['add', undefined, 3],
      ['same', 4, 4],
    ]);
    expect(hideSpaces(files)).toBe(hideSpaces(files));
  });

  it('gives the same files back when there is nothing to hide', () => {
    const files = [fileOf('@@ -1,2 +1,3 @@\n-a\n+b\n+ a\n c')];
    expect(hideSpaces(files)).toBe(files);
  });
});

describe('isGenerated', () => {
  it.each([
    ['pnpm-lock.yaml', true],
    ['app/Cargo.lock', true],
    ['dist/a.min.js', true],
    ['go.sum', true],
    ['src/lock.ts', false],
    ['src/block', false],
  ])('%s: %s', (path, generated) => {
    expect(isGenerated(path)).toBe(generated);
  });
});

describe('shownRows', () => {
  // Lines 5 to 11 (one added at 8), then 50 to 55 (one removed after 52).
  const { rows } = fileOf(
    '@@ -5,6 +5,7 @@ f\n a\n a\n a\n+b\n a\n a\n a\n@@ -49,7 +50,6 @@ g\n a\n a\n a\n-c\n a\n a\n a',
  );
  const second = rows.length - 8;
  const lines = Array.from({ length: 60 }, (_, index) => `line ${index + 1}`);

  it('offers the lines above each part and below the last', () => {
    const cuts = text(shownRows(rows, undefined, {})).filter((row) => row.startsWith('cut'));
    expect(cuts).toEqual(['cut 0', `cut ${second}`, `cut ${rows.length}`]);
  });

  it('shows the lines next to the code, with their numbers before the change', () => {
    const shown = shownRows(rows, lines, { [second]: 2, [rows.length]: 2 });
    expect(text(shown).slice(8, 12)).toEqual([`cut ${second}`, '·47/48', '·48/49', '49/50']);
    expect(shown[9]?.row.text).toBe('line 48');
    expect(text(shown).slice(-3)).toEqual(['·56/56', '·57/57', `cut ${rows.length}`]);
  });

  it('joins the parts once everything between them is shown', () => {
    const shown = text(shownRows(rows, lines, { 0: 30, [rows.length]: 30 }));
    expect(shown.slice(0, 5)).toEqual(['·1/1', '·2/2', '·3/3', '·4/4', '5/5']);
    expect(shown.at(-1)).toBe('·60/60');
    expect(shown.filter((row) => row.startsWith('cut'))).toEqual([`cut ${second}`]);
  });

  it('offers nothing for a whole file, nor past its end', () => {
    expect(text(shownRows(parsePatch('@@ -0,0 +1,2 @@\n+a\n+b'), undefined, {}))[0]).toBe(
      'cut undefined',
    );
    const end = parsePatch('@@ -1,3 +1,4 @@\n a\n a\n+b\n a');
    expect(text(shownRows(end, undefined, {})).at(-1)).toBe('3/4');
  });
});

describe('changedWords', () => {
  const wordsOf = (patch: string) => {
    const { rows } = fileOf(patch);
    return [...changedWords(rows)].map(([row, [start, end]]) => row.text.slice(start, end));
  };

  it('marks what differs between a line and the one that replaces it', () => {
    expect(
      wordsOf('@@ -1,2 +1,2 @@\n-const a = one(b);\n-same()\n+const a = two(b);\n+same();'),
    ).toEqual(['one', 'two', '', ';']);
  });

  it('marks nothing in lines with little in common, nor in those only added or removed', () => {
    expect(wordsOf('@@ -1,1 +1,1 @@\n-return total;\n+const session = useSession();')).toEqual([]);
    expect(wordsOf('@@ -1,2 +1,1 @@\n-a\n-b')).toEqual([]);
    expect(wordsOf('@@ -1,1 +1,2 @@\n+a\n b')).toEqual([]);
  });
});

describe('sideBySide', () => {
  it('puts a removed line in front of the one that replaces it', () => {
    const shown = parsePatch('@@ -1,4 +1,3 @@\n a\n-b\n-c\n-d\n+e\n f\n+g').map((row) => ({ row }));
    expect(sideBySide(shown)).toEqual([1, 2, 3, 4, 5, 3, 6, 7]);
  });
});

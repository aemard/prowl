import { describe, expect, it } from 'vitest';
import { highlight, markParts } from './highlight';

const marked = (path: string, line: string) =>
  highlight(path, line)
    .map(({ text, kind }) => (kind ? `[${kind}:${text}]` : text))
    .join('');

describe('highlight', () => {
  it.each([
    ['a.ts', "const a = 'it\\'s'; // const", "[k:const] a = [s:'it\\'s']; [c:// const]"],
    ['a.ts', 'see "http://x" /* b */ + constant', 'see [s:"http://x"] [c:/* b */] + constant'],
    ['a.go', ' * a line of a comment', '[c: * a line of a comment]'],
    ['a.ts', 'a * b', 'a * b'],
    ['a.py', 'def f(): # return', '[k:def] f():[c: # return]'],
    ['ci/Dockerfile', 'RUN a#b', 'RUN a#b'],
    ['README.md', 'for "you"', 'for "you"'],
    ['a.ts', '', ''],
  ])('%s: %s', (path, line, expected) => {
    expect(marked(path, line)).toBe(expected);
  });
});

it('markParts cuts the parts where the change starts and ends', () => {
  const parts = markParts(highlight('a.ts', "const a = 'b';"), [2, 12]);
  expect(parts.map(({ text, kind = '', marked }) => `${kind}${marked ? '*' : ''}:${text}`)).toEqual(
    ['k:co', 'k*:nst', '*: a = ', "s*:'b", "s:'", ':;'],
  );
});

it('leaves a very long line plain: one made to be slow would freeze the page', () => {
  const line = '"a\\'.repeat(1000);
  expect(highlight('a.ts', line)).toEqual([{ text: line }]);
});

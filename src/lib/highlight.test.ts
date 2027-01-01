import { describe, expect, it } from 'vitest';
import { highlight } from './highlight';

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

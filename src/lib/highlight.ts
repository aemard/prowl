/**
 * The words, texts and comments of a line of code, for the diff. ponytail: line by line and for
 * the common languages at once, so a text or comment over several lines is not followed; a real
 * highlighter is a dependency larger than the panel.
 */
export interface CodePart {
  text: string;
  /** Keyword, string or comment; none for the rest. */
  kind?: 'k' | 's' | 'c';
}

/** A part that is, or not, in what changed of its line. */
export interface MarkedPart extends CodePart {
  marked?: boolean;
}

const KEYWORDS =
  'abstract as async await bool boolean break case catch class const continue def default defer del do elif else end enum except export extends extern false False final finally fn for foreach from func function go if impl implements import in instanceof int interface is lambda let match mod module mut namespace new nil None not null of or package pass private protected pub public raise readonly record return self static string struct super switch template this throw throws trait true True try type typedef typeof undefined union unsafe use using val var virtual void when where while with yield';
const TEXT = '"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`';
const rule = (comment: string) =>
  new RegExp(`(${comment})|(${TEXT})|\\b(${KEYWORDS.replaceAll(' ', '|')})\\b`, 'g');

const SLASHES = rule('\\/\\/.*|\\/\\*.*?(?:\\*\\/|$)|^\\s*\\*(?:\\s.*|\\/)?$');
const HASH = rule('(?:^|\\s)#.*');
const LANGUAGES: [RegExp, RegExp][] = [
  [
    /\.(?:[cm]?[jt]sx?|java|kts?|swift|go|rs|[ch]|cc|cpp|hpp|cs|php|scala|dart|proto|s?css|less|vue|svelte|json5?|jsonc)$/i,
    SLASHES,
  ],
  [
    /(?:\.(?:py|rb|sh|bash|zsh|ya?ml|toml|tf|ex|exs|pl|r|jl|graphql)|(?:^|\/)(?:Dockerfile|Makefile))$/i,
    HASH,
  ],
];

/** `parts` cut at `start` and `end`, with what is between them marked. */
export function markParts(parts: CodePart[], [start, end]: [number, number]): MarkedPart[] {
  let at = 0;
  return parts.flatMap(({ text, kind }) => {
    const from = at;
    at += text.length;
    const cut = (a: number, b: number) => text.slice(Math.max(0, a - from), Math.max(0, b - from));
    return [
      { text: cut(from, start), kind },
      { text: cut(Math.max(from, start), end), kind, marked: true },
      { text: cut(Math.max(from, end), at), kind },
    ].filter((part) => part.text !== '');
  });
}

/** Longer is not code to read, and an unfinished text there takes the square of its length. */
const MAX_LENGTH = 2000;

/** The parts of `line`, of the file at `path`; one plain part for a language Prowl does not know. */
export function highlight(path: string, line: string): CodePart[] {
  const words =
    line.length > MAX_LENGTH ? undefined : LANGUAGES.find(([file]) => file.test(path))?.[1];
  if (!words) return [{ text: line }];
  const parts: CodePart[] = [];
  let end = 0;
  for (const match of line.matchAll(words)) {
    if (match.index > end) parts.push({ text: line.slice(end, match.index) });
    parts.push({ text: match[0], kind: match[1] ? 'c' : match[2] ? 's' : 'k' });
    end = match.index + match[0].length;
  }
  if (end < line.length) parts.push({ text: line.slice(end) });
  return parts;
}

import { type ComponentChildren, h } from 'preact';
import { t } from '../../lib/i18n';
import { GitHubLink } from './GitHubLink';
import './GitHubHtml.css';

/** Elements kept as they are, without their attributes. Any other gives only its content. */
const KEPT = new Set(
  'p ul ol li blockquote pre code strong em b i del s sub sup kbd table thead tbody tr th td details summary br hr'.split(
    ' ',
  ),
);
const VOID = new Set(['br', 'hr', 'img', 'input']);
/** Left out with all they hold. */
const DROPPED = new Set(['script', 'style', 'svg', 'template']);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: '\u00a0' };

const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = dec ? Number(dec) : Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

const attribute = (tag: string, name: string) => {
  const value = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return value === undefined ? undefined : decode(value);
};

/** One element, from its tag as GitHub wrote it and its content. */
function element(name: string, tag: string, children: ComponentChildren[], url: string) {
  if (DROPPED.has(name)) return null;
  // Full size images live on other hosts, which Prowl never contacts.
  if (name === 'img') {
    return (
      <GitHubLink class="gh-html__image" href={url}>
        {t('imageOnGitHub', attribute(tag, 'alt') ?? '')}
      </GitHubLink>
    );
  }
  if (name === 'input') return tag.includes(' checked') ? '☑ ' : '☐ ';
  if (name === 'a') {
    const href = attribute(tag, 'href') ?? '';
    return <GitHubLink href={href.startsWith('#') ? url : href}>{children}</GitHubLink>;
  }
  // Inside a pull request's own headings: bold, so the page's outline stays Prowl's.
  if (/^h[1-6]$/.test(name)) return <p class="gh-html__heading">{children}</p>;
  if (name === 'li' && tag.includes('task-list-item'))
    return <li class="gh-html__task">{children}</li>;
  // The colors of GitHub's highlighted code: `pl-k` (keyword), `pl-s` (string), `pl-c` (comment).
  const color = name === 'span' && /class="pl-([ksc])/.exec(tag)?.[1];
  if (color) return <span data-code={color}>{children}</span>;
  return KEPT.has(name) ? h(name, null, ...children) : children;
}

interface Open {
  name: string;
  tag: string;
  children: ComponentChildren[];
}

/** Builds elements from GitHub's sanitized HTML: only the ones above, all text as text. */
export function parseGitHubHtml(html: string, url: string): ComponentChildren[] {
  const root: Open = { name: '', tag: '', children: [] };
  const stack = [root];
  const top = () => stack[stack.length - 1] ?? root;
  const close = () => {
    const done = stack.pop() as Open;
    top().children.push(element(done.name, done.tag, done.children, url));
  };
  const parts = /<!--[\s\S]*?-->|<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>|[^<]+|</gi;
  for (const [text, slash, tagName] of html.matchAll(parts)) {
    const name = tagName?.toLowerCase();
    if (!name) {
      if (!text.startsWith('<!--')) top().children.push(decode(text));
    } else if (slash) {
      // A closing tag without its opening one is ignored; one left open inside closes with it.
      const from = stack.findLastIndex((open) => open.name === name);
      while (from > 0 && stack.length > from) close();
    } else {
      stack.push({ name, tag: text, children: [] });
      if (VOID.has(name)) close();
    }
  }
  while (stack.length > 1) close();
  return root.children;
}

/** GitHub's rendering of a description or comment; `url` is where the original is. */
export function GitHubHtml({ html, url }: { html: string; url: string }) {
  return <div class="gh-html">{parseGitHubHtml(html, url)}</div>;
}

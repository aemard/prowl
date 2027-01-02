import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { env } from '../../lib/env';
import { GitHubHtml } from './GitHubHtml';

const url = `${env.webUrl}/acme/web/pull/1`;
const show = (html: string) =>
  render(<GitHubHtml html={html} url={url} />).container.firstElementChild;

describe('GitHubHtml', () => {
  it('keeps the structure and decodes the text', () => {
    const box = show(
      '<h2>Why</h2><ul><li>a &amp; b &lt;i&gt; &#39;c&#x27; &copy;</li></ul><pre><span class="pl-k">let</span> x</pre>',
    );
    expect(box?.querySelector('.gh-html__heading')?.textContent).toBe('Why');
    expect(box?.querySelector('ul > li')?.textContent).toBe("a & b <i> 'c' &copy;");
    expect(box?.querySelector('pre [data-code="k"]')?.textContent).toBe('let');
  });

  it('shows task lists and names images, without loading them', () => {
    const box = show(
      '<li class="task-list-item"><input type="checkbox" checked> done</li><img src="https://evil.test/x.png" alt="The &quot;new&quot; page">',
    );
    expect(box?.textContent).toBe('☑  doneImage on GitHub: The "new" page');
    expect(box?.querySelector('img, input')).toBeNull();
    expect(box?.querySelector('a')?.getAttribute('href')).toBe(url);
  });

  it('links to GitHub only', () => {
    const box = show(
      `<a href="${env.webUrl}/a?x=1&amp;y=2">in</a><a href="#note">note</a><a href="https://evil.test">out</a><a href="javascript:alert(1)">js</a>`,
    );
    const links = [...(box?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'));
    expect(links).toEqual([`${env.webUrl}/a?x=1&y=2`, url]);
    expect(box?.textContent).toBe('innoteoutjs');
  });

  it('never makes another element, nor an attribute', () => {
    const box = show(
      '<p onclick="x()" style="color:red" title="a>b">one</p><script>two()</script><iframe src="x">three</iframe><style>p{}</style><!-- four --><svg><a href="x">five</a></svg>',
    );
    expect(box?.querySelector('script, iframe, style, svg')).toBeNull();
    expect(box?.querySelector('p')?.attributes).toHaveLength(0);
    expect(box?.textContent).toBe('onethree');
  });

  it('puts up with markup that does not match', () => {
    const box = show('</p>a < b<ul><li><strong>c</ul>d<em>e');
    expect(box?.textContent).toBe('a < bcde');
    expect(box?.querySelector('ul')?.textContent).toBe('c');
  });
});

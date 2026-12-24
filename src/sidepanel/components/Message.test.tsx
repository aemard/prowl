import { render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { fakeChrome } from '../../test/chrome';
import { Message } from './Message';

describe('localized markup', () => {
  it('keeps markup safe and keeps its place in each language', () => {
    fakeChrome().__state.locale = 'ja';
    const { container } = render(
      <Message id="classicTokenHelp" values={[<code>repo</code>, <code>read:org</code>]} />,
    );
    expect(container.textContent).toContain('。repo スコープ');
    expect(container.querySelector('code')?.textContent).toBe('repo');
  });

  it('renders untrusted values as text', () => {
    const { container } = render(<Message id="classicTokenHelp" values={['<img src=x>', '']} />);
    expect(container.textContent).toContain('<img src=x>');
    expect(container.querySelector('img')).toBeNull();
  });
});

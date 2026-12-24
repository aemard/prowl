import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { fakeChrome } from '../../test/chrome';
import { GitHubLink } from './GitHubLink';

describe('GitHubLink', () => {
  it('opens a GitHub page in a tab instead of navigating the panel', () => {
    const url = 'https://github.com/acme/widgets/pull/1';
    render(<GitHubLink href={url}>widgets#1</GitHubLink>);
    const link = screen.getByRole('link', { name: 'widgets#1' });
    expect(link.getAttribute('href')).toBe(url);
    expect(link.getAttribute('aria-description')).toBe('Opens in a new tab');
    expect(fireEvent.click(link)).toBe(false); // default prevented
    expect(fakeChrome().__state.createdTabs).toEqual([{ url }]);
  });

  it('leaves a Ctrl or Cmd click to Chrome, for a background tab', () => {
    const url = 'https://github.com/acme/widgets/pull/1';
    render(<GitHubLink href={url}>widgets#1</GitHubLink>);
    expect(fireEvent.click(screen.getByRole('link'), { ctrlKey: true })).toBe(true);
    expect(fakeChrome().__state.createdTabs).toEqual([]);
  });

  it.each([
    'https://ci.example/job/1',
    'https://github.com.evil.example/acme',
    'javascript:alert(1)',
    'not a url',
  ])('renders %s as plain text: no link, nothing to open', (url) => {
    render(
      <GitHubLink class="ci" href={url}>
        build
      </GitHubLink>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    const text = screen.getByText('build');
    expect(text.className).toBe('ci');
    fireEvent.click(text);
    expect(fakeChrome().__state.createdTabs).toEqual([]);
  });
});

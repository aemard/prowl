import { render, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CardLabels } from './CardLabels';

const label = (name: string) => ({ name, color: 'd73a4a' });
/** Lays the row out as a browser would: 10 px text, 4 px gaps, a 32 px "+N". */
function layout(rowWidth: number, labelWidths: Record<string, number>) {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    maxWidth: '80px',
    columnGap: '4px',
    fontSize: '10px',
  } as CSSStyleDeclaration);
  const width = (element: HTMLElement) =>
    element.classList.contains('pr-card__labels')
      ? rowWidth
      : element.classList.contains('pr-label--more')
        ? 32
        : (labelWidths[element.textContent ?? ''] ?? 0);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return width(this);
  });
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return width(this);
  });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return width(this);
  });
}
const shown = () =>
  [...document.querySelectorAll('.pr-label:not([data-overflow])')].map((el) => el.textContent);

afterEach(() => vi.restoreAllMocks());

describe('CardLabels', () => {
  it('names the labels that fit and counts the rest, past three', () => {
    layout(400, { bug: 30, design: 50, ui: 20, a11y: 40 });
    render(<CardLabels labels={['bug', 'design', 'ui', 'a11y'].map(label)} />);
    expect(shown()).toEqual(['bug', 'design', 'ui', '+1']);
    expect(screen.getByTitle('a11y').textContent).toBe('+1');
  });

  it('lets the last label shrink to 4em, and hides one that would get less', () => {
    const labels = ['bug', 'needs-design', 'accessibility'].map(label);
    // 30 + 4 + 80 + 4 + 40 (4em of the third) = 158: the third shrinks, no "+N" needed.
    layout(158, { bug: 30, 'needs-design': 80, accessibility: 80 });
    const { unmount } = render(<CardLabels labels={labels} />);
    expect(shown()).toEqual(['bug', 'needs-design', 'accessibility']);
    unmount();
    // A pixel less: "accessibility" joins the count instead of showing "a…".
    layout(157, { bug: 30, 'needs-design': 80, accessibility: 80 });
    render(<CardLabels labels={labels} />);
    expect(shown()).toEqual(['bug', 'needs-design', '+1']);
    expect(screen.getByText('+1').getAttribute('title')).toBe('accessibility');
  });

  it('renders nothing without labels', () => {
    const { container } = render(<CardLabels labels={[]} />);
    expect(container.innerHTML).toBe('');
  });
});

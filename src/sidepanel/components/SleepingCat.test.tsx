import { fireEvent, render } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';
import { SleepingCat } from './SleepingCat';

describe('SleepingCat', () => {
  it('wakes when touched and goes back to sleep', () => {
    const { container } = render(<SleepingCat />);
    const cat = container.firstElementChild as HTMLElement;
    const awake = () => cat.classList.contains('sleeping-cat--awake');
    expect(awake()).toBe(false);

    fireEvent.pointerEnter(cat);
    expect(awake()).toBe(true);

    fireEvent.animationEnd(cat.querySelector('.sleeping-cat__eyes') as Element);
    expect(awake()).toBe(false);

    fireEvent.pointerDown(cat);
    expect(awake()).toBe(true);
  });
});

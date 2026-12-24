import { fireEvent, render, screen } from '@testing-library/preact';
import { expect, it, vi } from 'vitest';
import { Segmented } from './Segmented';

it('is a labelled radio group that reports the choice made', () => {
  const onValueChange = vi.fn();
  render(
    <Segmented
      label="Theme"
      value="light"
      options={[
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark' },
      ]}
      onValueChange={onValueChange}
    />,
  );
  expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeTruthy();
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Light' }).checked).toBe(true);
  fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
  expect(onValueChange).toHaveBeenCalledWith('dark');
});

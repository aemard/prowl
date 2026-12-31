import { describe, expect, it } from 'vitest';
import { fakeChrome } from '../../test/chrome';
import { formatSnoozeEnd, tomorrowMorning } from './snooze';

// Wednesday 7 October 2026, 15:20 local time.
const WEDNESDAY = new Date(2026, 9, 7, 15, 20);

it('comes back tomorrow at 09:00, across a month end too', () => {
  expect(tomorrowMorning(WEDNESDAY)).toEqual(new Date(2026, 9, 8, 9, 0));
  expect(tomorrowMorning(new Date(2026, 9, 31, 23, 59).getTime())).toEqual(
    new Date(2026, 10, 1, 9, 0),
  );
});

describe('formatSnoozeEnd', () => {
  it('shows only the time today and the weekday otherwise', () => {
    expect(formatSnoozeEnd(new Date(2026, 9, 7, 18, 5), WEDNESDAY)).toMatch(/18:05|6:05/);
    expect(formatSnoozeEnd(new Date(2026, 9, 8, 9, 0).toISOString(), WEDNESDAY)).toMatch(/^\D+ /);
  });

  // Weekday then time, except where the locale puts the time first.
  it.each([
    ['en', /^Thu\b.*09:00/],
    ['fr', /^jeu\.?,? 09:00$/],
    ['de', /^Do\.?,? 09:00$/],
    ['es', /^jue\.?,? 09:00$/],
    ['ja', /^09:00\s*\(木\)$/],
    ['zh-CN', /^周四\s*09:00$/],
    ['zh-TW', /^週四\s*上午\s*09:00$/],
  ])('orders weekday and time as %s does', (locale, expected) => {
    fakeChrome().__state.locale = locale;
    expect(formatSnoozeEnd(new Date(2026, 9, 8, 9, 0), WEDNESDAY)).toMatch(expected);
    expect(formatSnoozeEnd(new Date(2026, 9, 7, 18, 5), WEDNESDAY)).not.toMatch(
      /周|週|木|Thu|jeu|Do|jue/,
    );
  });
});

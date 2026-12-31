/** Hiding a card for a while. Times are local, like the user's working day. */
import { uiLocale } from '../i18n';

const MORNING_HOUR = 9;

/** The next day at 09:00: when a card hidden at `now` comes back. */
export function tomorrowMorning(now: Date | number): Date {
  const day = new Date(now);
  day.setDate(day.getDate() + 1);
  day.setHours(MORNING_HOUR, 0, 0, 0);
  return day;
}

/**
 * "14:30" today, else "Mon 09:00": when a snooze ends, short. One format for weekday and time,
 * so each locale orders them its way ("09:00 (木)" in Japanese).
 */
export function formatSnoozeEnd(until: Date | number | string, now: Date | number): string {
  const end = new Date(until);
  const today = end.toDateString() === new Date(now).toDateString();
  return new Intl.DateTimeFormat(uiLocale(), {
    ...(today ? {} : { weekday: 'short' }),
    hour: '2-digit',
    minute: '2-digit',
  }).format(end);
}

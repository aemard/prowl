/**
 * Short relative time for the UI: "just now", "2 min ago", "3 h ago", "5 d ago". Future or
 * unparseable times read as "just now" (clock skew must not show "-1 min ago").
 */
import { messageLocale, t, uiLocale } from '../i18n';

export function formatRelativeTime(
  from: string | number | Date,
  now: number | Date = Date.now(),
): string {
  const seconds = Math.max(0, (new Date(now).getTime() - new Date(from).getTime()) / 1000) || 0;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return t('justNow');
  if (minutes < 60) return t('minAgo', minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('hAgo', hours);
  return t('dAgo', Math.floor(hours / 24));
}

/** A time of day for the UI, "14:05" or "2:05 PM" by the interface language. */
export const formatClock = (ms: number): string =>
  new Date(ms).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit' });

/**
 * A length of time in the text's language, with its plural: "3 days", "5 hours", "1 minute"
 * (`long`), or "40 days", "40 j", "40 Tg." (`short`). Whole days from a day, else whole hours
 * from an hour, else minutes, at least one.
 */
export function formatDuration(ms: number, unitDisplay: 'long' | 'short' = 'long'): string {
  const minutes = Math.max(1, Math.floor(ms / 60_000) || 0);
  const hours = Math.floor(minutes / 60);
  const [value, unit] =
    hours >= 24
      ? [Math.floor(hours / 24), 'day']
      : hours >= 1
        ? [hours, 'hour']
        : [minutes, 'minute'];
  return new Intl.NumberFormat(messageLocale(), { style: 'unit', unit, unitDisplay }).format(value);
}

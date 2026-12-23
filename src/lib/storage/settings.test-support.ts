import type { NotificationSettings, Section } from '../model';
import { defaultSettings, normalizeSettings } from './settings';

export const presets = (overrides: Partial<Record<string, boolean>> = {}): Section[] => [
  { id: 'authored', kind: 'authored', label: 'Created by me', enabled: overrides.authored ?? true },
  {
    id: 'review_requested',
    kind: 'review_requested',
    label: 'Review requested',
    enabled: overrides.review_requested ?? true,
  },
  {
    id: 'team_review_requested',
    kind: 'team_review_requested',
    label: 'Team reviews',
    enabled: overrides.team_review_requested ?? false,
  },
  { id: 'mentioned', kind: 'mentioned', label: 'Mentioned', enabled: overrides.mentioned ?? false },
  {
    id: 'assigned',
    kind: 'assigned',
    label: 'Assigned to me',
    enabled: overrides.assigned ?? false,
  },
  { id: 'your_turn', kind: 'your_turn', label: 'Your turn', enabled: overrides.your_turn ?? true },
];

export function sectionsOf(sections: unknown): Section[] {
  return normalizeSettings({ ...defaultSettings(), sections }).sections;
}

/** Notifications on with every event, not only the four on by default. */
export function everyNotification(): NotificationSettings {
  const { notifications } = defaultSettings();
  const events = Object.keys(notifications.events).map((type) => [type, true]);
  return {
    ...notifications,
    enabled: true,
    events: Object.fromEntries(events) as NotificationSettings['events'],
  };
}

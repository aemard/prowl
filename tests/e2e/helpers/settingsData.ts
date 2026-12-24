import type { Settings } from '../../../src/lib/model';
import { defaultSettings } from '../../../src/lib/storage/settings';

/** Every optional part of the settings in use: a custom section, repository chips, quiet hours. */
export const busySettings: Partial<Settings> = {
  ...defaultSettings(),
  sections: [
    ...defaultSettings().sections.map((section) => ({
      ...section,
      enabled: section.id !== 'assigned',
    })),
    { id: 'custom-1', kind: 'custom', label: 'Bugs', enabled: true, query: 'label:bug' },
  ],
  repoInclude: ['acme', 'octo/docs'],
  repoExclude: ['northwind-engineering/internal-platform-services-monorepo'],
  notifications: {
    ...defaultSettings().notifications,
    events: { ...defaultSettings().notifications.events, ci_passed: false },
    quietHours: { enabled: true, start: '22:00', end: '08:00' },
  },
};

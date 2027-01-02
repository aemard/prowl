/**
 * The stored preferences and local state of the domain model: settings, per-PR local state and
 * panel organization. Re-exported by `model.ts`, which is the module everything imports.
 */
import type { PrEventType, Section } from './model';

/** Local-only per-PR state. Never sent anywhere. */
export interface PrLocalState {
  /** PR id -> ISO time the snooze ends. */
  snoozed: Record<string, string>;
  /** PR ids with notifications muted. */
  muted: Record<string, true>;
  /** PR id -> `updatedAt` value the user has seen. */
  seen: Record<string, string>;
  /** Useful facts observed at that timestamp (CI can change without changing updatedAt). */
  seenFacts?: Record<string, string>;
}

/** Local panel organization for one account; search text is deliberately session-only. */
export interface PanelState {
  login: string;
  activeSectionId?: string;
  foldedGroups: string[];
  /** "Not now" on the first-run offer of notifications (`NotifyOffer`): it never shows again. */
  notifyOfferDismissed?: true;
  /** The full page shows the two versions of a file side by side. */
  splitDiff?: true;
  /** The pull request to open in the next panel or full page (`state/handover.ts`). */
  openPr?: string;
}

export interface QuietHours {
  enabled: boolean;
  /** Local time, `HH:MM`, 24h. A window may wrap past midnight (22:00 -> 07:00). */
  start: string;
  end: string;
}

export interface NotificationSettings {
  enabled: boolean;
  events: Record<PrEventType, boolean>;
  quietHours: QuietHours;
}

/** `attention`: PRs that need the viewer (`needsYou`). `unseen`: changed since seen. */
export type BadgeMode = 'attention' | 'unseen' | 'off';

export type Theme = 'system' | 'light' | 'dark';

export type Language = 'system' | 'en' | 'ja' | 'zh-CN' | 'zh-TW' | 'fr' | 'de' | 'es';

export type SortOrder = 'updated' | 'created' | 'repo';

/** How much room a collapsed card takes: every row, or two lines. */
export type Density = 'comfortable' | 'compact';

/** Days without activity before a PR goes into its section's fold; 0 is off. */
export type InactiveFoldDays = 0 | 14 | 30 | 60 | 90;

export interface Settings {
  version: 3;
  sections: Section[];
  /** `owner/name` or `owner`. Empty = all repositories. */
  repoInclude: string[];
  /** `owner/name` or `owner`. Applied after include. */
  repoExclude: string[];
  /** Integer minutes, minimum 2, default 2. */
  pollIntervalMinutes: number;
  /** Results fetched per section, 1-100, default 50. */
  maxPerSection: number;
  notifications: NotificationSettings;
  badge: BadgeMode;
  theme: Theme;
  /** `system` follows Chrome's interface language; an explicit choice overrides it. */
  language: Language;
  sort: SortOrder;
  /**
   * A PR with no activity on GitHub (`updatedAt`) for this many days, and that does
   * not need the viewer, goes into a counted fold at the end of its section. 0 is off; default 30.
   */
  foldInactiveAfterDays: InactiveFoldDays;
  density: Density;
  /** The list groups each section's PRs under their repository (independent of `sort`). */
  groupByRepo: boolean;
  /** Expanded cards offer summaries and CI explanations from Chrome's on-device AI. */
  localAi: boolean;
  /**
   * The list's single-key shortcuts (j, k, o, s, r, /, ?) are on. Off, only keys with a
   * modifier and the focused control's own keys work (WCAG 2.1.4): speech input and stray keys
   * cannot trigger them. Default true.
   */
  singleKeyShortcuts: boolean;
  /**
   * Team keys (`org/slug`, lowercase) left out of the team section. Empty = every discovered
   * team is followed, and so is any team discovered later.
   */
  unfollowedTeams: string[];
}

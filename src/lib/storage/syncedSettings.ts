/**
 * Settings another device synced, merged into this device's. An older Prowl normalizes what it
 * pulls with its own rules: it drops the fields later versions added, and pushes that copy back.
 * Adopting it whole would reset them here, so a copy written by an older version keeps this
 * device's values for every field added since. Only the newer code can tell (an installed
 * release cannot be changed), and it marks its copies with its version, so the rule holds for
 * versions to come: a device that knows more always keeps what an older copy cannot carry.
 */
import type { Section, Settings } from '../model';
import { isRecord } from './guards';
import { normalizeSettings, SETTINGS_VERSION, storedVersion } from './settings';

type Keep = (incoming: Settings, local: Settings) => Settings;

/** `incoming`'s sections with `local`'s copy of `id` back where `local` has it. */
function keepSection(incoming: Section[], local: Section[], id: string): Section[] {
  const index = local.findIndex((section) => section.id === id);
  const mine = local[index];
  if (!mine) return incoming;
  const others = incoming.filter((section) => section.id !== id);
  return [...others.slice(0, index), mine, ...others.slice(index)];
}

/** What a copy written before each version lacks, keyed by the version that added it. */
const ADDED_IN: Readonly<Record<number, Keep>> = {
  3: (incoming, local) => ({
    ...incoming,
    // Version 2 reads the turn badge as its default, "attention". Its copy cannot tell that
    // default from a deliberate choice, so it never replaces "turn" here: picking "attention" on
    // a version 2 device does not reach a device that has "turn" (decisions.md, 2026-11-30).
    badge: local.badge === 'turn' && incoming.badge === 'attention' ? 'turn' : incoming.badge,
    sections: keepSection(incoming.sections, local.sections, 'your_turn'),
    notifications: {
      ...incoming.notifications,
      events: {
        ...incoming.notifications.events,
        review_requested: local.notifications.events.review_requested,
        your_turn: local.notifications.events.your_turn,
      },
    },
    localAi: local.localAi,
    singleKeyShortcuts: local.singleKeyShortcuts,
  }),
  4: (incoming, local) => ({
    ...incoming,
    foldInactiveAfterDays: local.foldInactiveAfterDays,
    density: local.density,
  }),
};

/**
 * `remote` (untrusted, normalized like any stored value) as this device adopts it: whole when a
 * version at least as recent as this one wrote it, else with `local`'s values for what was added
 * since that version.
 */
export function mergeSyncedSettings(remote: unknown, local: Settings): Settings {
  let merged = normalizeSettings(remote);
  const from = isRecord(remote) ? storedVersion(remote.version) : SETTINGS_VERSION;
  for (let version = from + 1; version <= SETTINGS_VERSION; version += 1) {
    merged = ADDED_IN[version]?.(merged, local) ?? merged;
  }
  return merged;
}

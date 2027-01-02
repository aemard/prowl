import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import {
  isMuted,
  isSnoozed,
  mute,
  snooze,
  unmute,
  unsnooze,
  updatePrLocal,
} from '../../lib/storage/prLocal';
import { tomorrowMorning } from '../../lib/time/snooze';
import { prRef } from '../state/prActions';
import { prLocal, settings, snapshot } from '../state/store';
import {
  BellIcon,
  BellSlashIcon,
  ClockIcon,
  CopyIcon,
  EyeIcon,
  KebabHorizontalIcon,
  LinkIcon,
} from './icons';
import { leaveCard } from './listFocus';
import { IconButton } from './ui/IconButton';
import { Menu, type MenuEntry } from './ui/Menu';
import { showToast, type ToastOptions } from './ui/Toast';

/**
 * Branch names are chosen by the PR's author and may hold shell syntax (`$(...)`, `;`, `|`) or
 * bidi controls that disguise them; such a name gets a warning before it reaches a terminal.
 */
export const isRiskyBranchName = (name: string) =>
  /[^\w./+@-]/.test(name) || /[\u202A-\u202E\u2066-\u2069]/.test(name);

/** Copies `text`, with a fallback for when the async clipboard is refused. */
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copies `text` and says what it was, not the text: a long branch name would fill the toast. */
export async function copyAndSay(text: string, done: ToastOptions) {
  showToast((await copy(text)) ? done : { message: t('couldNotCopy'), tone: 'danger' });
}

const branchCopied = (name: string): ToastOptions =>
  isRiskyBranchName(name)
    ? {
        message: t('copiedButThisBranchNameContainsShellCharactersQuote'),
        tone: 'danger',
        durationMs: 10_000,
      }
    : { message: t('branchNameCopied'), tone: 'success' };

/** Sets the focused card aside until tomorrow morning (it leaves the list), with a way back. */
export function hideUntilTomorrow(id: string, title: string) {
  leaveCard();
  const until = tomorrowMorning(Date.now());
  void updatePrLocal((state) => snooze(state, id, until));
  showToast({
    message: t('hiddenUntilTomorrow', title),
    tone: 'success',
    action: { label: t('undo'), onClick: () => void updatePrLocal((s) => unsnooze(s, id)) },
  });
}

/** Muting means something only while Prowl notifies at all. */
function muteEntries(pr: PullRequest): MenuEntry[] {
  if (!settings.value.notifications.enabled) return [];
  const muted = isMuted(prLocal.value, pr.id);
  return [
    {
      id: 'mute',
      label: muted ? t('unmuteNotifications') : t('muteNotifications'),
      icon: muted ? <BellIcon /> : <BellSlashIcon />,
      onSelect: () => void updatePrLocal((state) => (muted ? unmute : mute)(state, pr.id)),
    },
  ];
}

function entries(pr: PullRequest, now: number): MenuEntry[] {
  return [
    {
      id: 'copy-link',
      label: t('copyLink'),
      icon: <LinkIcon />,
      onSelect: () => void copyAndSay(pr.url, { message: t('linkCopied'), tone: 'success' }),
    },
    {
      id: 'copy-branch',
      label: t('copyBranchName'),
      icon: <CopyIcon />,
      onSelect: () => void copyAndSay(pr.headRefName, branchCopied(pr.headRefName)),
    },
    ...(snapshot.value && !snapshot.value.pullRequests[pr.id] ? [] : localEntries(pr, now)),
  ];
}

/** Hiding and muting: only for a pull request Prowl follows, not one a search found. */
function localEntries(pr: PullRequest, now: number): MenuEntry[] {
  const hidden = isSnoozed(prLocal.value, pr.id, now);
  return [
    'separator',
    hidden
      ? {
          id: 'show',
          label: t('showAgain'),
          icon: <EyeIcon />,
          onSelect: () => {
            leaveCard();
            void updatePrLocal((state) => unsnooze(state, pr.id));
          },
        }
      : {
          id: 'hide',
          label: t('hideUntilTomorrow'),
          icon: <ClockIcon />,
          shortcut: settings.value.singleKeyShortcuts ? 's' : undefined,
          onSelect: () => hideUntilTomorrow(pr.id, pr.title),
        },
    ...muteEntries(pr),
  ];
}

/**
 * The card's "More actions" menu: only what the card does nowhere else. The title opens the pull
 * request, and what changes it on GitHub is in the expanded card. Hiding and muting are local only
 * (`prLocal`), so they never reach GitHub.
 */
export function PrMenu({ pr, now }: { pr: PullRequest; now: number }) {
  return (
    <Menu
      align="end"
      items={entries(pr, now)}
      label={t('actionsFor', prRef(pr))}
      trigger={(props) => (
        <IconButton
          {...props}
          class="pr-card__menu"
          size="sm"
          label={t('moreActionsFor', pr.title)}
        >
          <KebabHorizontalIcon />
        </IconButton>
      )}
    />
  );
}

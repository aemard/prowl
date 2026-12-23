import { useId } from 'preact/hooks';
import { t } from '../../lib/i18n';
import type { BadgeMode, NotificationSettings, PrEventType } from '../../lib/model';
import { DEFAULT_SETTINGS, normalizeTime, PR_EVENT_TYPES } from '../../lib/storage/settings';
import { BellIcon } from '../components/icons';
import { Button } from '../components/ui/Button';
import { Select, type SelectOption } from '../components/ui/Select';
import { Switch } from '../components/ui/Switch';
import { TextField } from '../components/ui/TextField';
import { showToast } from '../components/ui/Toast';
import { saveSettings } from '../state/settings';
import { settings } from '../state/store';
import { SettingsGroup } from './SettingsGroup';
import { BADGE_HINTS, EVENT_LABELS, quietHoursNote } from './SettingsModel';

export const BADGES: SelectOption<BadgeMode>[] = [
  { value: 'turn', label: t('yourTurnSection') },
  { value: 'attention', label: t('needsAttention') },
  { value: 'unseen', label: t('unseenChanges') },
  { value: 'off', label: t('off') },
];

/** On by default: the events that ask something of the viewer, listed first. */
const ASKING = PR_EVENT_TYPES.filter((type) => DEFAULT_SETTINGS.notifications.events[type]);
/** The other events, under the collapsed "More events". */
const MORE = PR_EVENT_TYPES.filter((type) => !DEFAULT_SETTINGS.notifications.events[type]);

type UpdateNotifications = (
  change: (current: NotificationSettings) => NotificationSettings,
) => void;

function EventSwitches({
  types,
  events,
  update,
  ...list
}: {
  types: readonly PrEventType[];
  events: NotificationSettings['events'];
  update: UpdateNotifications;
  'aria-labelledby'?: string;
  'aria-label'?: string;
}) {
  return (
    <ul class="settings-list" {...list}>
      {types.map((type) => (
        <li key={type}>
          <Switch
            label={EVENT_LABELS[type].label}
            description={EVENT_LABELS[type].description}
            checked={events[type]}
            onChange={(next) => update((n) => ({ ...n, events: { ...n.events, [type]: next } }))}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * Shows a notification from the panel itself, with the same icon as the real ones. Its id starts
 * with `test:`, which the worker does not know, so a click only clears it.
 */
async function sendTestNotification(): Promise<void> {
  try {
    await chrome.notifications.create(`test:${Date.now()}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
      title: t('prowlTestNotification'),
      message: t('notificationsFromProwlLookLikeThis'),
    });
    showToast({ message: t('testNotificationSent') });
  } catch {
    showToast({ message: t('couldNotShowANotification'), tone: 'danger' });
  }
}

/** The daily window without notifications, and a note when it is unusual. */
function QuietHoursSettings({
  quietHours,
  update,
}: {
  quietHours: NotificationSettings['quietHours'];
  update: UpdateNotifications;
}) {
  const note = quietHours.enabled ? quietHoursNote(quietHours) : null;
  const setTime = (key: 'start' | 'end', value: string) => {
    const time = normalizeTime(value);
    if (time) update((n) => ({ ...n, quietHours: { ...n.quietHours, [key]: time } }));
  };
  return (
    <>
      <Switch
        label={t('quietHours')}
        description={t('silenceNotificationsAtSetTimesEveryDayInYour')}
        checked={quietHours.enabled}
        onChange={(next) =>
          update((n) => ({ ...n, quietHours: { ...n.quietHours, enabled: next } }))
        }
      />
      {quietHours.enabled && (
        <div class="settings-pair">
          <TextField
            label={t('from')}
            type="time"
            value={quietHours.start}
            onValueChange={(value) => setTime('start', value)}
          />
          <TextField
            label={t('until')}
            type="time"
            value={quietHours.end}
            onValueChange={(value) => setTime('end', value)}
          />
        </div>
      )}
      {note && <p class="settings-note">{note}</p>}
    </>
  );
}

/**
 * Everything that reaches the user outside the panel: the toolbar badge, then desktop
 * notifications (the master switch, the events that ask something of the user with the others
 * under "More events", quiet hours and a test button).
 */
export function NotificationsSettings() {
  const eventsId = useId();
  const { notifications, badge } = settings.value;
  const { enabled, events, quietHours } = notifications;
  const update: UpdateNotifications = (change) =>
    void saveSettings((current) => ({ ...current, notifications: change(current.notifications) }));

  return (
    <>
      <SettingsGroup>
        <Select
          label={t('toolbarBadge')}
          value={badge}
          options={BADGES}
          hint={BADGE_HINTS[badge]}
          onValueChange={(value) => void saveSettings({ badge: value })}
        />
      </SettingsGroup>
      <SettingsGroup>
        <Switch
          label={t('desktopNotifications')}
          description={t('desktopNotificationsHint')}
          checked={enabled}
          onChange={(next) => update((n) => ({ ...n, enabled: next }))}
        />

        {enabled ? (
          <>
            <h3 id={eventsId} class="settings-subtitle">
              {t('notifyMeWhen')}
            </h3>
            <EventSwitches
              types={ASKING}
              events={events}
              update={update}
              aria-labelledby={eventsId}
            />
            <details class="settings-more">
              <summary>{t('moreEvents')}</summary>
              <EventSwitches
                types={MORE}
                events={events}
                update={update}
                aria-label={t('moreEvents')}
              />
            </details>
            <div class="settings-test">
              <Button
                class="settings-add"
                icon={<BellIcon />}
                onClick={() => void sendTestNotification()}
              >
                {t('sendTestNotification')}
              </Button>
              <p class="settings-note">{t('nothingAppearsCheckThatYourSystemLetsChromeShow')}</p>
            </div>
          </>
        ) : null}
      </SettingsGroup>
      {enabled && (
        <SettingsGroup>
          <QuietHoursSettings quietHours={quietHours} update={update} />
        </SettingsGroup>
      )}
    </>
  );
}

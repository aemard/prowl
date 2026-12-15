import { useId } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { DEFAULT_SETTINGS } from '../../lib/storage/settings';
import { dismissNotifyOffer, notifyOfferDismissed } from '../state/listContext';
import { saveSettings } from '../state/settings';
import { settings } from '../state/store';
import { BellIcon } from './icons';
import { Button } from './ui/Button';
import { showToast } from './ui/Toast';
import './NotifyOffer.css';

/** The card goes away under the focus: hand it to the view, not to the page body. */
const refocus = () => document.querySelector<HTMLElement>('main')?.focus();

async function enable() {
  const saved = await saveSettings((current) => ({
    ...current,
    // The events that ask something of the viewer, whatever was chosen while they were off.
    notifications: {
      ...current.notifications,
      enabled: true,
      events: { ...DEFAULT_SETTINGS.notifications.events },
    },
  }));
  if (!saved) return;
  refocus();
  showToast({ message: t('notificationsTurnedOn'), tone: 'success' });
}

/**
 * Offers desktop notifications once a list has loaded (the list only renders after a successful
 * poll), while they are off: "Enable" turns them on with the default events, "Not now" hides the
 * offer for good for this account on this device (`PanelState.notifyOfferDismissed`).
 */
export function NotifyOffer() {
  const titleId = useId();
  if (settings.value.notifications.enabled || notifyOfferDismissed.value) return null;
  return (
    <section class="notify-offer" aria-labelledby={titleId}>
      <BellIcon size={16} />
      <div class="notify-offer__body">
        <p id={titleId} class="notify-offer__title">
          {t('notifyOfferTitle')}
        </p>
        <p class="notify-offer__text">{t('notifyOfferText')}</p>
        <div class="notify-offer__actions">
          <Button size="sm" variant="primary" onClick={() => void enable()}>
            {t('enableNotifications')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              refocus();
              void dismissNotifyOffer();
            }}
          >
            {t('notNow')}
          </Button>
        </div>
      </div>
    </section>
  );
}

import { useEffect, useState } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { OPEN_PANEL_COMMAND } from '../../lib/model';
import { Message } from '../components/Message';
import { Switch } from '../components/ui/Switch';
import { saveSettings } from '../state/settings';
import { settings } from '../state/store';
import { SettingsGroup } from './SettingsGroup';

/** The shortcut Chrome gives the open-panel command: the suggested one unless the user changed it. */
function useOpenShortcut(): string | undefined {
  const [shortcut, setShortcut] = useState<string>();
  useEffect(() => {
    void chrome.commands
      .getAll()
      .then((all) => setShortcut(all.find((c) => c.name === OPEN_PANEL_COMMAND)?.shortcut ?? ''));
  }, []);
  return shortcut;
}

/** The last card of the Display page. */
export function ShortcutsSettings() {
  const shortcut = useOpenShortcut();
  return (
    <SettingsGroup title={t('keyboardShortcuts')}>
      <Switch
        label={t('singleKeyShortcutsLabel')}
        description={t('singleKeyShortcutsDescription')}
        checked={settings.value.singleKeyShortcuts}
        onChange={(checked) => void saveSettings({ singleKeyShortcuts: checked })}
      />
      {shortcut !== undefined && (
        <p class="settings-note">
          {shortcut ? (
            <Message id="openWithShortcut" values={[<kbd>{shortcut}</kbd>]} />
          ) : (
            t('noKeyboardShortcutOpensProwlYet')
          )}{' '}
          {t('changeItAtChromeExtensionsShortcuts')}
        </p>
      )}
    </SettingsGroup>
  );
}

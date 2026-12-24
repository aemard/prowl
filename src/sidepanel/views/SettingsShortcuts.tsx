import { t } from '../../lib/i18n';
import { ShortcutList } from '../components/Shortcuts';
import { Switch } from '../components/ui/Switch';
import { saveSettings } from '../state/settings';
import { settings } from '../state/store';
import { SettingsGroup } from './SettingsGroup';

/** Every key and what it does, then the switch for the ones a stray key press could trigger. */
export function ShortcutsSettings() {
  return (
    <>
      <SettingsGroup description={t('shortcutsIntro')}>
        <ShortcutList />
        <p class="settings-note">{t('changeTheKeyThatOpensProwl')}</p>
      </SettingsGroup>
      <SettingsGroup>
        <Switch
          label={t('singleKeyShortcutsLabel')}
          description={t('singleKeyShortcutsDescription')}
          checked={settings.value.singleKeyShortcuts}
          onChange={(checked) => void saveSettings({ singleKeyShortcuts: checked })}
        />
      </SettingsGroup>
    </>
  );
}

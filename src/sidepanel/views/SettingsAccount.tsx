import { useState } from 'preact/hooks';
import { t } from '../../lib/i18n';
import { SignOutIcon } from '../components/icons';
import { SignOutDialog } from '../components/SignOutDialog';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { auth } from '../state/store';
import { SettingsGroup } from './SettingsGroup';
import { TOKEN_TYPES, tokenExpiry } from './SettingsModel';

/** Who is signed in, with what kind of token, and the way out. */
export function AccountSettings() {
  const [confirming, setConfirming] = useState(false);
  const account = auth.value;
  if (!account) return null;
  const { viewer, tokenType, scopes } = account;
  const expiry = tokenExpiry(account.expiresAt, Date.now());

  return (
    <SettingsGroup>
      <div class="settings-account">
        <Avatar src={viewer.avatarUrl} />
        <p class="settings-account__names">
          <strong>{viewer.login}</strong>
          {viewer.name && <span class="settings-note">{viewer.name}</span>}
        </p>
      </div>
      <dl class="settings-facts">
        <div>
          <dt>{t('token')}</dt>
          <dd>{TOKEN_TYPES[tokenType]}</dd>
        </div>
        <div>
          <dt>{t('scopes')}</dt>
          <dd>
            {scopes.length > 0 ? (
              <span class="settings-scopes">
                {scopes.map((scope) => (
                  <Badge key={scope} variant="outline">
                    {scope}
                  </Badge>
                ))}
              </span>
            ) : tokenType === 'fine_grained' ? (
              t('noneFineGrainedTokensUsePerRepositoryPermissions')
            ) : (
              t('none')
            )}
          </dd>
        </div>
        {expiry && (
          <div>
            <dt>{t('expires')}</dt>
            <dd>{expiry}</dd>
          </div>
        )}
      </dl>
      <Button class="settings-add" icon={<SignOutIcon />} onClick={() => setConfirming(true)}>
        {t('signOut')}
      </Button>
      <SignOutDialog open={confirming} onClose={() => setConfirming(false)} />
    </SettingsGroup>
  );
}

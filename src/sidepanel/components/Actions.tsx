import { useEffect } from 'preact/hooks';
import type { CheckStep, FullCheck } from '../../lib/github/checks';
import { messageLocale, t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { checkGroups, loadChecks } from '../state/checks';
import { detailKey } from '../state/prDetail';
import { GitHubLink } from './GitHubLink';
import { MaintenanceActions } from './MaintenanceActions';
import { CHECK_LOOK, RequiredBadge } from './PullRequestDetailLists';
import { Button } from './ui/Button';
import { Skeleton } from './ui/Skeleton';
import './Actions.css';

/** "42s", "3m 5s", "1h 2m": the two largest units; empty under a second. */
function took(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const parts: [number, string][] = [
    [Math.floor(seconds / 3600), 'hour'],
    [Math.floor(seconds / 60) % 60, 'minute'],
    [seconds % 60, 'second'],
  ];
  const first = parts.findIndex(([value]) => value > 0);
  return parts
    .slice(Math.max(0, first), first + 2)
    .filter(([value]) => value > 0)
    .map(([value, unit]) =>
      new Intl.NumberFormat(messageLocale(), {
        style: 'unit',
        unit,
        unitDisplay: 'narrow',
      }).format(value),
    )
    .join(' ');
}

/** The name and result of a check, or of one of its steps. */
function Result({ name, state, ms }: CheckStep) {
  const { tone, Icon, label } = CHECK_LOOK[state];
  return (
    <>
      <span class="pr-detail__icon" data-tone={tone} title={label}>
        <Icon size={12} />
        <span class="sr-only">{label}</span>
      </span>
      <span class="run__name">{name}</span>
      {ms !== undefined && <span class="pr-detail__state">{took(ms)}</span>}
    </>
  );
}

/** One check: what it reported and its steps, open at once when it needs a look. */
function Run({ check }: { check: FullCheck }) {
  const { state, title, reports, steps, url, required } = check;
  return (
    <details class="run" open={state === 'failed'}>
      <summary class="run__summary">
        <Result {...check} />
        {required && <RequiredBadge />}
      </summary>
      <div class="run__body">
        {title && <p>{title}</p>}
        {reports.map(({ at, message, isError }, index) => (
          <div class="run__report" data-error={isError} key={index}>
            {at && <code>{at}</code>}
            <p>{message}</p>
          </div>
        ))}
        {steps.length > 0 && (
          <ol class="pr-detail__list">
            {steps.map((step, index) => (
              <li class="pr-detail__row" key={index}>
                <Result {...step} />
              </li>
            ))}
          </ol>
        )}
        {url && <GitHubLink href={url}>{t('viewOnGitHub')}</GitHubLink>}
      </div>
    </details>
  );
}

/** The full page's checks: by workflow, with their steps, times and errors. */
export function Actions({ pr, id }: { pr: PullRequest; id: string }) {
  const key = detailKey(pr);
  useEffect(() => {
    void loadChecks(pr);
  }, [key]);
  const entry = checkGroups.value[pr.id];
  return (
    <>
      <fieldset class="pr-actions" aria-label={t('actionsFor2', String(pr.number))}>
        <MaintenanceActions pr={pr} />
      </fieldset>
      {entry?.error && (
        <p role="alert">
          <strong>{t('couldNotLoad')}</strong> {entry.error}{' '}
          <Button size="sm" onClick={() => void loadChecks(pr, true)}>
            {t('tryAgain')}
          </Button>
        </p>
      )}
      {!entry?.groups && !entry?.error && <Skeleton shape="rect" height={120} />}
      {entry?.groups?.map(({ name, checks }, index) => (
        <section key={name} aria-labelledby={`${id}-workflow-${index}`}>
          <h3 class="pr-detail__label" id={`${id}-workflow-${index}`}>
            {name || t('checks')}
          </h3>
          <div class="runs">
            {checks.map((check) => (
              <Run key={`${check.id}:${check.state}`} check={check} />
            ))}
          </div>
        </section>
      ))}
      {entry?.groups?.length === 0 && (
        <p class="pr-detail__hint">
          {t(pr.checks.total > 0 ? 'thisTokenCanTReadChecks' : 'noChecksOnTheLatestCommit')}
        </p>
      )}
      {entry?.complete === false && (
        <p class="pr-detail__hint">
          {t('someDetailsAreOnlyOnGitHub')}{' '}
          <GitHubLink href={`${pr.url}/checks`}>{t('viewOnGitHub')}</GitHubLink>
        </p>
      )}
    </>
  );
}

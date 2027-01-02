import { useEffect } from 'preact/hooks';
import type { CheckStep, FullCheck } from '../../lib/github/checks';
import type { ChangedFile } from '../../lib/github/files';
import { messageLocale, t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { changes, loadChanges } from '../state/changes';
import { checkGroups, loadChecks } from '../state/checks';
import { detailKey } from '../state/prDetail';
import type { LinePlace } from './FileIndex';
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

/** What a check reported. On a line of a changed file, its place goes to the diff there. */
function Report({
  report: { path, line, message, isError },
  onLine,
}: {
  report: FullCheck['reports'][number];
  onLine?: (place: LinePlace) => void;
}) {
  const where = [path, line].filter(Boolean).join(':');
  return (
    <div class="run__report" data-error={isError}>
      {path &&
        (onLine ? (
          <button type="button" class="run__where" onClick={() => onLine({ path, line })}>
            {where}
          </button>
        ) : (
          <code>{where}</code>
        ))}
      <p>{message}</p>
    </div>
  );
}

interface RunProps {
  check: FullCheck;
  /** What the pull request changes, once read. */
  files?: ChangedFile[];
  onLine: (place: LinePlace) => void;
}

/** One check: what it reported and its steps, open at once when it needs a look. */
function Run({ check, files, onLine }: RunProps) {
  const { state, title, reports, steps, url, required } = check;
  return (
    <details class="run" open={state === 'failed'}>
      <summary class="run__summary">
        <Result {...check} />
        {required && <RequiredBadge />}
      </summary>
      <div class="run__body">
        {title && <p>{title}</p>}
        {reports.map((report, index) => (
          <Report
            key={index}
            report={report}
            onLine={files?.some(({ path }) => path === report.path) ? onLine : undefined}
          />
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
export function Actions({
  pr,
  id,
  onLine,
}: {
  pr: PullRequest;
  id: string;
  onLine: (place: LinePlace) => void;
}) {
  const key = detailKey(pr);
  useEffect(() => {
    void loadChecks(pr);
  }, [key]);
  const entry = checkGroups.value[pr.id];
  const onFiles = entry?.groups?.some(({ checks }) =>
    checks.some(({ reports }) => reports.some(({ path }) => path)),
  );
  useEffect(() => {
    if (onFiles) void loadChanges(pr);
  }, [onFiles, key]);
  const files = changes.value[pr.id]?.files;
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
              <Run key={`${check.id}:${check.state}`} check={check} files={files} onLine={onLine} />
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

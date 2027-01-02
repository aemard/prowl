import { env } from '../../lib/env';
import type { ChangedFile } from '../../lib/github/files';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { openGitHubUrl } from '../openUrl';
import { changes } from '../state/changes';
import { CopyIcon, KebabHorizontalIcon, LinkExternalIcon } from './icons';
import { copyAndSay } from './PrMenu';
import { IconButton } from './ui/IconButton';
import { Menu } from './ui/Menu';

/** The whole file on GitHub, as the pull request leaves it. */
function fileUrl(pr: PullRequest, path: string) {
  const sha = changes.value[pr.id]?.sha ?? pr.headSha;
  const where = [pr.repo.owner, pr.repo.name, 'blob', sha, ...path.split('/')];
  return `${env.webUrl}/${where.map(encodeURIComponent).join('/')}`;
}

/** What one does with a changed file besides reading it. */
export function FileMenu({ pr, file }: { pr: PullRequest; file: ChangedFile }) {
  const { path, status } = file;
  const url = fileUrl(pr, path);
  return (
    <Menu
      align="end"
      items={[
        {
          id: 'copy',
          label: t('copyPath'),
          icon: <CopyIcon />,
          onSelect: () => void copyAndSay(path, { message: t('pathCopied'), tone: 'success' }),
        },
        // A removed file is not there any more.
        ...(status === 'removed'
          ? []
          : [
              {
                id: 'open',
                label: t('viewOnGitHub'),
                icon: <LinkExternalIcon />,
                href: url,
                onSelect: () => void openGitHubUrl(url),
              },
            ]),
      ]}
      label={t('actionsFor', path)}
      trigger={(props) => (
        <IconButton {...props} size="sm" label={t('moreActionsFor', path)}>
          <KebabHorizontalIcon />
        </IconButton>
      )}
    />
  );
}

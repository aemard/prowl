import { hideSpaces } from '../../lib/diffRows';
import type { PartPath } from '../../lib/github/commits';
import { t } from '../../lib/i18n';
import type { PullRequest } from '../../lib/model';
import { changes, spacesHidden } from '../state/changes';
import { setSplitDiff, splitDiff } from '../state/listContext';
import { partsOf } from '../state/parts';
import { ChevronDownIcon } from './icons';
import { Button } from './ui/Button';
import { Menu } from './ui/Menu';
import { Select } from './ui/Select';

/** Folds or opens every file shown; one pull request is open at a time. */
function foldAll(open: boolean) {
  for (const file of document.querySelectorAll<HTMLDetailsElement>('.diff > details'))
    file.open = open;
}

/** How the files are shown: side by side, without white space, all open or folded. */
export function DisplayMenu({ pr }: { pr: PullRequest }) {
  const files = changes.value[pr.id]?.files;
  const spaces = files !== undefined && hideSpaces(files) !== files;
  return (
    <Menu
      align="end"
      items={[
        {
          id: 'split',
          label: t('sideBySide'),
          checkRole: 'menuitemcheckbox',
          checked: splitDiff.value,
          onSelect: () => void setSplitDiff(!splitDiff.value),
        },
        ...(spaces
          ? [
              {
                id: 'spaces',
                label: t('hideWhitespace'),
                checkRole: 'menuitemcheckbox' as const,
                checked: spacesHidden.value,
                onSelect: () => {
                  spacesHidden.value = !spacesHidden.value;
                },
              },
            ]
          : []),
        'separator',
        { id: 'open', label: t('expandAllFiles'), onSelect: () => foldAll(true) },
        { id: 'fold', label: t('collapseAllFiles'), onSelect: () => foldAll(false) },
      ]}
      trigger={(props) => (
        <Button {...props} size="sm" variant="ghost">
          {t('display')}
          <ChevronDownIcon size={12} />
        </Button>
      )}
    />
  );
}

/** All the changes, those since one's own last review, or one commit. */
export function PartPicker({
  pr,
  part,
  onPart,
}: {
  pr: PullRequest;
  part: PartPath | '';
  onPart: (part: PartPath | '') => void;
}) {
  const parts = partsOf(pr.id);
  if (parts.length === 0) return null;
  return (
    <Select<PartPath | ''>
      label={t('changesToShow')}
      hideLabel
      value={part}
      options={[{ value: '', label: t('allChanges') }, ...parts]}
      onValueChange={onPart}
    />
  );
}

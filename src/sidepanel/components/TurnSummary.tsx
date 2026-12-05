import { countMessage } from '../../lib/i18n';
import type { Snapshot } from '../../lib/model';
import { formatDuration } from '../../lib/time/relative';
import { turnSummary } from '../../lib/turn/whoseTurn';
import './TurnSummary.css';

/**
 * One or two sentences above the "Your turn" list: the queue and how long its oldest has waited
 * ("4 waiting on you · oldest 3 days", a duration, not a relative time), and the viewer's stuck PRs.
 */
export function TurnSummary({ snapshot, now }: { snapshot: Snapshot; now: number }) {
  const { waiting, oldest, stuck } = turnSummary(snapshot, now);
  if (waiting === 0 && stuck === 0) return null;
  return (
    <p class="turn-summary">
      {oldest &&
        waiting > 0 &&
        countMessage(
          waiting,
          'turnSummaryWaitingOne',
          'turnSummaryWaitingOther',
          formatDuration(now - Date.parse(oldest)),
        )}{' '}
      {stuck > 0 && countMessage(stuck, 'turnSummaryStuckOne', 'turnSummaryStuckOther')}
    </p>
  );
}

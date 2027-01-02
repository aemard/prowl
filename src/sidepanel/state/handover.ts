/** From the panel to the full page and back, on the same pull request. */
import { t } from '../../lib/i18n';
import { showToast } from '../components/ui/Toast';
import { handOver } from './listContext';
import { expandedIds } from './prDetail';
import { hasDrafts } from './reviewDrafts';

/** Nothing can move text to the other document: with some not sent, this one stays. */
function leave() {
  if (hasDrafts()) showToast({ message: t('keptOpenUnsent'), durationMs: 0 });
  else window.close();
}

/**
 * Opens `prId`, or the card last opened, on the full page, which takes the panel's place.
 * ponytail: always a new tab. Going back to one already open means acting on existing tabs, and
 * `docs/privacy.md` promises that Prowl only ever opens new ones.
 */
export async function openFullPage(prId = expandedIds.peek().at(-1)): Promise<void> {
  await handOver(prId);
  await chrome.tabs.create({ url: chrome.runtime.getURL('sidepanel/index.html?page') });
  leave();
}

/** Closes the full page for the side panel, on the pull request shown. */
export async function backToPanel(): Promise<void> {
  await handOver(expandedIds.peek()[0]);
  const { id } = await chrome.windows.getCurrent();
  if (id !== undefined) await chrome.sidePanel.open({ windowId: id });
  leave();
}

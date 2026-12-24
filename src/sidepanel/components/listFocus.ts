/**
 * Focuses the expand button of the card `step` away from the focused one (the first when none is
 * focused). From a repository header, the card just after or before it: cards of a folded group
 * are not in the DOM, so they are skipped.
 */
export function moveFocus(step: 1 | -1) {
  const toggles = [...document.querySelectorAll<HTMLElement>('.pr-list .pr-card__toggle')];
  if (toggles.length === 0) return;
  const from = document.activeElement;
  const card = from?.closest('.pr-card');
  let next = 0;
  if (card) {
    const index = toggles.findIndex((toggle) => toggle.closest('.pr-card') === card);
    next = Math.min(Math.max(index + step, 0), toggles.length - 1);
  } else if (from?.closest('.repo-group__heading')) {
    const after = toggles.findIndex(
      (toggle) => from.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    next = step === 1 ? after : (after === -1 ? toggles.length : after) - 1;
  }
  toggles[next]?.focus();
  toggles[next]?.scrollIntoView({ block: 'nearest' });
}

/** Before the focused card leaves the list: to the next one, else the previous, else the list. */
export function leaveCard() {
  const card = document.activeElement?.closest('.pr-card');
  if (!card) return;
  const stuck = () => document.activeElement?.closest('.pr-card') === card;
  moveFocus(1);
  if (stuck()) moveFocus(-1);
  if (stuck()) document.querySelector('main')?.focus();
}

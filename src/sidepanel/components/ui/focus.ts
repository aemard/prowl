/**
 * After a control that had the focus left the page with what it acted on: focuses `target`, else
 * the main region, so keyboard and screen reader users keep their place instead of restarting at
 * the top. Does nothing when something else took the focus.
 */
export function recoverFocus(target?: () => HTMLElement | null | undefined): void {
  requestAnimationFrame(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    (target?.() ?? document.querySelector('main'))?.focus();
  });
}

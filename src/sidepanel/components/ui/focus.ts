import type { RefObject } from 'preact';
import { useLayoutEffect } from 'preact/hooks';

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

/**
 * For a component whose render may reorder `root`: moving an element in the DOM drops its focus,
 * and takes an open modal or menu inside it out of the top layer. Puts both back, before the next
 * key could reach the list's shortcuts instead of the text being typed.
 * ponytail: `Element.moveBefore` keeps all of this, once Preact uses it.
 */
export function useKeepFocus(root: RefObject<HTMLElement>): void {
  const active = document.activeElement;
  const had = active instanceof HTMLElement && root.current?.contains(active) ? active : null;
  useLayoutEffect(() => {
    if (!had?.isConnected || document.activeElement === had) return;
    const dialog = had.closest<HTMLDialogElement>('dialog[open]');
    if (dialog && !dialog.matches(':modal')) {
      // Not close(): its event would tell the owner that the user closed it.
      dialog.removeAttribute('open');
      dialog.showModal();
    }
    const menu = had.closest<HTMLElement>('[popover]');
    if (menu && !menu.matches(':popover-open')) {
      menu.showPopover();
      // A menu follows its trigger on resize (`ui/Menu`).
      window.dispatchEvent(new Event('resize'));
    }
    had.focus({ preventScroll: true });
  });
}

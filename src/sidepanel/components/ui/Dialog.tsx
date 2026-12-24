import type { ComponentChildren, RefObject, TargetedKeyboardEvent } from 'preact';
import { useId, useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../../lib/i18n';
import { AlertIcon, XIcon } from '../icons';
import { cx, focusableIn } from './cx';
import { recoverFocus } from './focus';
import { IconButton } from './IconButton';
import './Dialog.css';

export interface DialogProps {
  open: boolean;
  /** Called on Esc, the close button, a backdrop click, or a native close. */
  onClose: () => void;
  /** Sentence case; names the dialog. */
  title: string;
  /** Short explanation under the title; also the dialog's accessible description. */
  description?: ComponentChildren;
  children?: ComponentChildren;
  /** Action buttons, right-aligned. Put the least destructive one first. */
  footer?: ComponentChildren;
  /**
   * Why the dialog's action failed, announced and shown above the footer: the dialog stays open
   * so the user can try again or cancel (a toast would sit under the modal, unseen).
   */
  error?: string;
  /** Element focused on open. Defaults to the first focusable element in the body or footer. */
  initialFocus?: RefObject<HTMLElement>;
  /**
   * While set, the close button is disabled and takes this label, which says why (an action is
   * being sent). Esc and the backdrop still call `onClose`, which must ignore them meanwhile.
   */
  closeBlocked?: string;
  /** Close when the backdrop is clicked (default true). */
  closeOnBackdrop?: boolean;
  class?: string;
}

/**
 * Modal dialog on the native `<dialog>` element: top layer, inert background, focus trapped
 * inside, Esc closes, and focus returns to whatever had it before opening.
 */
export function Dialog(props: DialogProps) {
  return props.open ? <OpenDialog {...props} /> : null;
}

function useDialogLifecycle(onClose: () => void, initialFocus?: RefObject<HTMLElement>) {
  const ref = useRef<HTMLDialogElement>(null);
  const active = useRef(true);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Our own cleanup closes the native dialog too; that must not call onClose again.
  const requestClose = () => {
    if (active.current) onCloseRef.current();
  };
  useLayoutEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement as HTMLElement | null;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    const content = dialog.querySelectorAll('.ui-dialog__body, .ui-dialog__footer');
    const first = [...content].flatMap((el) => focusableIn(el))[0];
    (initialFocus?.current ?? first ?? dialog).focus();
    return () => {
      active.current = false;
      if (dialog.open) dialog.close();
      if (previous?.isConnected) previous.focus();
      // What opened it may be leaving the page with it.
      recoverFocus();
    };
  }, []);
  return { ref, requestClose };
}

function onDialogKeyDown(event: TargetedKeyboardEvent<HTMLDialogElement>) {
  // Esc belongs to the dialog (the `cancel` event closes it): a handler of whatever contains
  // the dialog in the DOM, such as a card that folds on Esc, must not see it as its own.
  if (event.key === 'Escape') event.stopPropagation();
  if (event.key !== 'Tab') return;
  const items = focusableIn(event.currentTarget);
  const first = items[0];
  const last = items[items.length - 1];
  const current = document.activeElement;
  if (!first || !last) {
    event.preventDefault();
  } else if (event.shiftKey && (current === first || current === event.currentTarget)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && current === last) {
    event.preventDefault();
    first.focus();
  }
}

function DialogContent({
  title,
  description,
  children,
  footer,
  error,
  onClose,
  closeBlocked,
  titleId,
  descriptionId,
}: DialogProps & { titleId: string; descriptionId: string }) {
  return (
    <div class="ui-dialog__panel">
      <div class="ui-dialog__header">
        <h2 id={titleId} class="ui-dialog__title">
          {title}
        </h2>
        <IconButton
          label={closeBlocked ?? t('close')}
          size="sm"
          class="ui-dialog__close"
          disabled={closeBlocked !== undefined}
          onClick={onClose}
        >
          <XIcon />
        </IconButton>
      </div>
      {description && (
        <p id={descriptionId} class="ui-dialog__description">
          {description}
        </p>
      )}
      {children && <div class="ui-dialog__body">{children}</div>}
      {error && (
        <p class="ui-dialog__error" role="alert">
          <AlertIcon size={16} />
          <span>{error}</span>
        </p>
      )}
      {footer && <div class="ui-dialog__footer">{footer}</div>}
    </div>
  );
}

function OpenDialog({ closeOnBackdrop = true, ...props }: DialogProps) {
  const { ref, requestClose } = useDialogLifecycle(props.onClose, props.initialFocus);
  const titleId = useId();
  const descriptionId = useId();
  const pressedBackdrop = useRef(false);
  return (
    <dialog
      ref={ref}
      class={cx('ui-dialog', props.class)}
      aria-labelledby={titleId}
      aria-describedby={props.description ? descriptionId : undefined}
      tabIndex={-1}
      onCancel={(event) => {
        // Esc: stay controlled by the parent instead of letting the browser close it.
        event.preventDefault();
        requestClose();
      }}
      onClose={requestClose}
      onKeyDown={onDialogKeyDown}
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (closeOnBackdrop && pressedBackdrop.current && event.target === event.currentTarget) {
          requestClose();
        }
        pressedBackdrop.current = false;
      }}
    >
      <DialogContent
        {...props}
        onClose={requestClose}
        titleId={titleId}
        descriptionId={descriptionId}
      />
    </dialog>
  );
}
